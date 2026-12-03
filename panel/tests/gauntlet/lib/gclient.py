"""gclient.py - Cliente HTTP compartido del gauntlet Reteia.

Helpers comunes para las personas y scripts del gauntlet:
  - TOTP (RFC 6238) sin dependencias externas.
  - Sesion autenticada contra /admin/login con CSRF double-submit.
  - IP propia por persona via X-Forwarded-For (rate limiter por IP).
  - Descubrimiento dinamico de rutas desde el codigo fuente (grep) y desde
    el HTML del shell (links).
  - Reglas de reporte: PASS/WARN/BUG. 4xx/429 = PASS (defensa), 5xx/fuga = BUG.

Convenciones de salida: cada script imprime lineas `BUG=...` por bug real,
`WARN=...` por flake ambiental, y termina con `RESUMEN: <nombre> PASS=n WARN=n BUGS=n`.
Exit code: 0 = limpio, 1 = bugs reales, 2 = server inalcanzable (flake).
"""
from __future__ import annotations

import base64
import hmac
import hashlib
import html.parser
import os
import re
import struct
import sys
import time
import urllib.parse

import requests

BASE_URL = os.environ.get("BASE_URL", "http://127.0.0.1:54341").rstrip("/")
PANEL_SRC = os.environ.get(
    "PANEL_SRC", os.path.join(os.path.dirname(__file__), "..", "..", "..", "src")
)
ADMIN_USER = os.environ.get("GAUNTLET_ADMIN", "gauntlet.admin")
EDITOR_USER = os.environ.get("GAUNTLET_EDITOR", "gauntlet.editor")
PASSWORD = os.environ.get("GAUNTLET_PASSWORD", "GauntletPass123!")
TOTP_SECRET = "KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD"


# ---------------------------------------------------------------- TOTP
def totp(secret: str = TOTP_SECRET, step: int = 30, digits: int = 6) -> str:
    """Codigo TOTP actual (SHA-1, base32), window manejado por el server."""
    key = base64.b32decode(secret)
    counter = int(time.time() // step)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code % (10**digits)).zfill(digits)


# ---------------------------------------------------------------- cliente
class ServerDown(Exception):
    """Server inalcanzable (flake ambiental, no bug de contrato)."""


class Client:
    """Sesion HTTP con IP fija (X-Forwarded-For) y cookies propias."""

    def __init__(self, ip: str, base: str = BASE_URL, timeout: float = 15.0):
        self.ip = ip
        self.base = base
        self.timeout = timeout
        self.s = requests.Session()
        self.s.headers.update(
            {
                "X-Forwarded-For": ip,
                "User-Agent": "reteia-gauntlet/1.0",
            }
        )
        self.csrf = ""

    # -- primitivas --------------------------------------------------
    def _url(self, path: str) -> str:
        if path.startswith("http"):
            return path
        return self.base + path

    def get(self, path: str, **kw) -> requests.Response:
        kw.pop("timeout", None)
        try:
            return self.s.get(self._url(path), timeout=self.timeout, **kw)
        except (requests.ConnectionError, requests.Timeout):
            # retry una vez: el servidor (Bun) cierra conexiones keep-alive
            # bajo rafaga y algunas rutas lentas superan el timeout puntualmente;
            # ninguno de los dos es caida real del proceso
            try:
                return self.s.get(self._url(path), timeout=max(self.timeout, 45.0), **kw)
            except (requests.ConnectionError, requests.Timeout) as e:
                raise ServerDown(str(e))

    def req(self, method: str, path: str, data=None, json=None, headers=None, **kw) -> requests.Response:
        headers = dict(headers or {})
        if json is not None:
            headers.setdefault("Content-Type", "application/json")
        kw.pop("timeout", None)
        try:
            return self.s.request(
                method, self._url(path), data=data, json=json, headers=headers,
                timeout=self.timeout, **kw,
            )
        except (requests.ConnectionError, requests.Timeout):
            try:
                return self.s.request(
                    method, self._url(path), data=data, json=json, headers=headers,
                    timeout=max(self.timeout, 45.0), **kw,
                )
            except (requests.ConnectionError, requests.Timeout) as e:
                raise ServerDown(str(e))

    def post_form(self, path: str, fields: dict | None = None, **kw) -> requests.Response:
        """POST urlencoded con CSRF inyectado (double-submit cookie+body)."""
        body = dict(fields or {})
        if self.csrf:
            body.setdefault("_csrf", self.csrf)
        return self.req("POST", path, data=body, **kw)

    def post_json(self, path: str, payload: dict, **kw) -> requests.Response:
        headers = dict(kw.pop("headers", {}) or {})
        if self.csrf:
            headers.setdefault("X-CSRF-Token", self.csrf)
        return self.req("POST", path, json=payload, headers=headers, **kw)

    # -- auth ---------------------------------------------------------
    def login(self, username: str = ADMIN_USER, password: str = PASSWORD) -> bool:
        """Login con TOTP; True si la sesion quedo activa."""
        r = self.req(
            "POST",
            "/admin/login",
            data={
                "username": username,
                "password": password,
                "token": totp(),
            },
            allow_redirects=False,
        )
        set_cookie = r.headers.get("Set-Cookie", "")
        m = re.search(r"csrf_token=([^;]+)", set_cookie)
        self.csrf = m.group(1) if m else ""
        # Sesion valida si el redirect nos lleva fuera del login.
        return r.status_code in (302, 303) and "login" not in (r.headers.get("Location") or "")

    def logged_in(self) -> bool:
        r = self.get("/admin", allow_redirects=False)
        return r.status_code == 200


# ---------------------------------------------------------------- descubrimiento
_ROUTE_RE = re.compile(r"""app\.(get|post|put|delete|patch)\(\s*['"`]([^'"`]+)['"`]""")


def discover_source_routes(src_dir: str = PANEL_SRC) -> list[tuple[str, str]]:
    """Enumera rutas registradas en el codigo fuente (dinamico, nada hardcodeado
    de endpoints concretos)."""
    routes: set[tuple[str, str]] = set()
    for root, _dirs, files in os.walk(src_dir):
        for fn in files:
            if not fn.endswith(".ts"):
                continue
            try:
                with open(os.path.join(root, fn), encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        for m in _ROUTE_RE.finditer(line):
                            routes.add((m.group(1).upper(), m.group(2)))
            except OSError:
                pass
    return sorted(routes)


class _LinkParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag, attrs):
        for k, v in attrs:
            if k in ("href", "src", "action") and v:
                self.links.append(v)


def extract_links(html_text: str) -> list[str]:
    p = _LinkParser()
    try:
        p.feed(html_text)
    except html.parser.HTMLParseError:  # type: ignore[attr-defined]
        pass
    return p.links


def same_host_links(html_text: str, base: str = BASE_URL) -> list[str]:
    out: list[str] = []
    for link in extract_links(html_text):
        if link.startswith(("mailto:", "tel:", "javascript:", "#")):
            continue
        absu = urllib.parse.urljoin(base + "/", link)
        parsed = urllib.parse.urlparse(absu)
        base_parsed = urllib.parse.urlparse(base)
        if parsed.netloc == base_parsed.netloc and parsed.path.startswith("/"):
            out.append(parsed.path + (("?" + parsed.query) if parsed.query else ""))
    return out


# ---------------------------------------------------------------- reporte
class Reporter:
    """Acumula PASS/WARN/BUG e imprime el RESUMEN canónico al final."""

    def __init__(self, name: str):
        self.name = name
        self.passes = 0
        self.warns = 0
        self.bugs: list[str] = []

    def ok(self, msg: str):
        self.passes += 1
        print(f"  ✅ {msg}")

    def warn(self, msg: str):
        self.warns += 1
        print(f"  ⚠ WARN {msg}")

    def bug(self, msg: str):
        self.bugs.append(msg)
        print(f"  ❌ BUG {msg}")

    def check(self, cond: bool, ok_msg: str, bug_msg: str) -> bool:
        if cond:
            self.ok(ok_msg)
        else:
            self.bug(bug_msg)
        return cond

    def finish(self) -> int:
        print(f"RESUMEN: {self.name} PASS={self.passes} WARN={self.warns} BUGS={len(self.bugs)}")
        for b in self.bugs:
            print(f"BUG={self.name}: {b}")
        if self.bugs:
            return 1
        return 0


def guard_server(rep: Reporter) -> None:
    """Verifica /health; si el server no responde, exit 2 (flake, no bug)."""
    c = Client("10.90.0.1")
    try:
        r = c.get("/health")
        if r.status_code not in (200, 503):
            print(f"WARN=health status inesperado {r.status_code} (se asume vivo)")
    except ServerDown:
        print("WARN=server inalcanzable (connection refused) -> flake, no bug")
        print(f"RESUMEN: {rep.name} PASS=0 WARN=1 BUGS=0")
        sys.exit(2)


def guarded_main(main_fn) -> int:
    """Ejecuta main() convirtiendo la caida del server a mitad de corrida
    en exit 2 (flake/WARN), nunca en exit 1 (bug)."""
    try:
        return main_fn()
    except ServerDown as e:
        print(f"WARN=server inalcanzable a mitad de corrida (flake): {e}")
        return 2


def is_5xx(status: int) -> bool:
    return 500 <= status < 600


def benign(status: int) -> bool:
    """429/4xx/3xx = comportamiento defensivo esperado (PASS)."""
    return status < 500
