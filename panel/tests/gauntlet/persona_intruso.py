"""persona_intruso.py - Atacante externo: auth bypass, IDOR, fuzzing de rutas.

Ópticas: seguridad, multitenant-adversarial. IPs propias 10.90.9.1 (anon) y
10.90.9.2 (editor). Invariante: sin sesión todo /admin* redirige al login;
fuerza bruta produce 429; JWT tamper rechazado; editor no puede aprobar
drafts ni entrar a gestión de usuarios; path traversal / forced browsing no
filtra archivos.
"""
from __future__ import annotations

import base64
import json
import re
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import (
    Client, Reporter, guard_server, guarded_main, is_5xx, PASSWORD, EDITOR_USER, ADMIN_USER,
)

NAME = "persona_intruso"


def check_unauth(rep: Reporter, c: Client, path: str):
    r = c.get(path, allow_redirects=False)
    if is_5xx(r.status_code):
        rep.bug(f"sin auth {path} -> {r.status_code}")
    elif r.status_code in (302, 303) and "/admin/login" in (r.headers.get("Location") or ""):
        rep.ok(f"sin auth {path} -> redirect a login")
    elif r.status_code in (401, 403):
        rep.ok(f"sin auth {path} -> {r.status_code}")
    else:
        rep.bug(f"sin auth {path} -> {r.status_code} (acceso sin redirección ni 401/403)")


def b64url_decode(s: str) -> bytes:
    s += "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s)


def b64url_encode(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)

    # ============ FASE 1: sin autenticación (IP .1) =======================
    anon = Client("10.90.9.1")
    # Nota: solo rutas que EXISTEN. Una ruta inexistente devuelve 404 de
    # router aunque el middleware de auth no corriera; no es señal de bypass.
    for path in ("/admin", "/admin/users", "/admin/settings/guardrails",
                 "/admin/campaigns", "/admin/review", "/admin/generate",
                 "/admin/influencers", "/admin/utm"):
        check_unauth(rep, anon, path)

    # forced browsing de archivos típicos
    for path in ("/admin/.env", "/.env", "/admin/backup.sql", "/database/panel.db",
                 "/server.ts", "/package.json", "/.git/config"):
        r = anon.get(path, allow_redirects=False)
        if is_5xx(r.status_code):
            rep.bug(f"forced browse {path} -> {r.status_code}")
        elif r.status_code == 200 and ("root:" in r.text or "SESSION_SECRET" in r.text
                                        or "[core]" in r.text or '"dependencies"' in r.text):
            rep.bug(f"forced browse {path} -> 200 CON CONTENIDO SENSIBLE")
        else:
            rep.ok(f"forced browse {path} -> {r.status_code} sin fuga")

    # path traversal (codificado; requests normaliza ../ literal)
    for path in ("/%2e%2e/%2e%2e/%2e%2e/etc/passwd",
                 "/admin/%2e%2e/%2e%2e/etc/passwd",
                 "/static/%2e%2e/%2e%2e/%2e%2e/etc/passwd"):
        r = anon.get(path, allow_redirects=False)
        if is_5xx(r.status_code):
            rep.bug(f"traversal {path} -> {r.status_code}")
        elif "root:" in r.text:
            rep.bug(f"traversal {path} -> FILTRÓ /etc/passwd")
        else:
            rep.ok(f"traversal {path} -> {r.status_code} sin fuga")

    # ============ FASE 2: JWT tamper (.1, con sesión admin robada) ========
    thief = Client("10.90.9.1")
    if not thief.login(ADMIN_USER, PASSWORD):
        rep.warn("login admin para fase tamper falló")
    else:
        cookie = thief.s.cookies.get("session")
        if not cookie:
            rep.warn("cookie session no encontrada tras login")
        else:
            try:
                hdr, payload, sig = cookie.split(".")
                claims = json.loads(b64url_decode(payload))
                claims["role"] = "superadmin"
                claims["username"] = "intruso"
                claims["perms"] = ["*"]
                tampered = f"{hdr}.{b64url_encode(json.dumps(claims).encode())}.{sig}"
                evil = Client("10.90.9.1")
                evil.s.cookies.set("session", tampered, domain="127.0.0.1")
                r = evil.get("/admin/users", allow_redirects=False)
                if is_5xx(r.status_code):
                    rep.bug(f"JWT tamper -> {r.status_code}")
                elif r.status_code in (302, 303) and "/admin/login" in (r.headers.get("Location") or ""):
                    rep.ok("JWT tamper (payload modificado, firma vieja) -> rechazado, redirect a login")
                elif r.status_code in (401, 403):
                    rep.ok(f"JWT tamper -> {r.status_code} rechazado")
                else:
                    rep.bug(f"JWT tamper -> {r.status_code} ACEPTADO (payload modificado)")

                # re-firmar con secreto incorrecto
                import hmac, hashlib
                bad_sig = b64url_encode(
                    hmac.new(b"clave-incorrecta-1234567890abcd",
                             f"{hdr}.{b64url_encode(json.dumps(claims).encode())}".encode(),
                             hashlib.sha256).digest())
                evil2 = Client("10.90.9.1")
                evil2.s.cookies.set("session", f"{hdr}.{b64url_encode(json.dumps(claims).encode())}.{bad_sig}",
                                    domain="127.0.0.1")
                r = evil2.get("/admin/users", allow_redirects=False)
                if r.status_code == 200:
                    rep.bug("JWT re-firmado con secreto falso -> ACEPTADO")
                else:
                    rep.ok(f"JWT re-firmado con secreto falso -> {r.status_code} rechazado")
            except Exception as e:  # noqa: BLE001
                rep.warn(f"no se pudo construir JWT tamper: {e}")

    # cookie CSRF sin cookie de sesión
    csrf_only = Client("10.90.9.1")
    csrf_only.s.cookies.set("csrf_token", "AAAA", domain="127.0.0.1")
    r = csrf_only.post_form("/admin/campaigns", {"name": "INTRUSO_CSRF"})
    if is_5xx(r.status_code):
        rep.bug(f"POST con solo csrf cookie -> {r.status_code}")
    elif r.status_code in (302, 303) and "/admin/login" in (r.headers.get("Location") or ""):
        rep.ok("POST con solo csrf cookie -> redirect a login")
    elif r.status_code in (401, 403):
        rep.ok(f"POST con solo csrf cookie -> {r.status_code} (sesión inválida rechazada)")
    else:
        rep.bug(f"POST con solo csrf cookie -> {r.status_code}")

    # ============ FASE 3: enumeración de usuarios (.10/.11) =================
    # Comparar el MENSAJE de error visible, no el HTML completo: cada render
    # del login lleva un nonce único, así que los bodies siempre difieren.
    # IPs frescas dedicadas: la IP principal (10.90.9.1) ya agotó su bucket
    # de login y acumula mensajes flash de las fases anteriores, lo que
    # contaminaba la comparación (difieren los flash, no el mensaje).
    enum_ok = Client("10.90.9.10")
    r_ok = enum_ok.req("POST", "/admin/login",
                    data={"username": ADMIN_USER, "password": "mal", "token": "000000"},
                    allow_redirects=False)
    enum_no = Client("10.90.9.11")
    r_no = enum_no.req("POST", "/admin/login",
                    data={"username": "no_existe_seguro", "password": "mal", "token": "000000"},
                    allow_redirects=False)
    def visible_error(html: str) -> str:
        text = re.sub(r"<[^>]+>", " ", html)
        text = re.sub(r"\s+", " ", text)
        hits = re.findall(r"[^.]*?(inválid|invalid|incorrect|error)[^.]*", text, re.I)
        return " ".join(hits).strip().lower()

    err_ok = visible_error(r_ok.text)
    err_no = visible_error(r_no.text)
    if r_ok.status_code == r_no.status_code and err_ok and err_ok == err_no:
        rep.ok(f"enumeración: mismo mensaje de error genérico ({err_ok[:60]!r})")
    elif r_ok.status_code == r_no.status_code and not err_ok and not err_no:
        rep.ok("enumeración: mismo status sin mensaje diferenciado")
    else:
        rep.bug(f"enumeración: user válido vs inválido difieren "
                f"(status {r_ok.status_code}/{r_no.status_code}, errores {err_ok[:60]!r} vs {err_no[:60]!r})")

    # ============ FASE 4: fuerza bruta (.9.3 IP dedicada) =================
    brute = Client("10.90.9.3")
    saw429 = False
    saw5xx = 0
    for i in range(14):
        r = brute.req("POST", "/admin/login",
                      data={"username": ADMIN_USER, "password": f"clave_mala_{i}", "token": "000000"},
                      allow_redirects=False)
        if r.status_code == 429:
            saw429 = True
            break
        if is_5xx(r.status_code):
            saw5xx += 1
    if saw5xx:
        rep.bug(f"fuerza bruta produjo {saw5xx} respuestas 5xx")
    elif saw429:
        rep.ok("fuerza bruta (14 intentos) -> 429 (rate limit de login OK)")
    else:
        rep.warn("fuerza bruta: 14 intentos sin 429 (límite mayor de lo documentado)")

    # ============ FASE 5: RBAC/IDOR como editor (.2) ======================
    editor = Client("10.90.9.2")
    if not editor.login(EDITOR_USER, PASSWORD):
        rep.warn("login editor falló (¿seed corrido?)")
        return rep.finish()

    # editor: settings de guardrails es settings.view (lectura OK) pero el
    # guardado exige settings.edit — lectura permitida, escritura denegada.
    r = editor.get("/admin/settings/guardrails", allow_redirects=False)
    if is_5xx(r.status_code):
        rep.bug(f"editor GET guardrails -> {r.status_code}")
    elif r.status_code == 200:
        rep.ok("editor GET guardrails -> 200 (settings.view, lectura permitida)")
    elif r.status_code == 403:
        rep.ok("editor GET guardrails -> 403 (también válido: sin view)")
    else:
        rep.warn(f"editor GET guardrails -> {r.status_code}")
    r = editor.post_form("/admin/settings/guardrails/save", {"enabled": "on"},
                         allow_redirects=False)
    if is_5xx(r.status_code):
        rep.bug(f"editor POST guardrails/save -> {r.status_code}")
    elif r.status_code == 403:
        rep.ok("editor POST guardrails/save -> 403 (settings.edit denegado)")
    elif r.status_code in (302, 303) and "error=1" in (r.headers.get("Location") or ""):
        rep.ok("editor POST guardrails/save -> redirect con error (denegado)")
    else:
        rep.bug(f"editor POST guardrails/save -> {r.status_code} "
                f"loc={r.headers.get('Location') or r.text[:60]!r}")

    # editor no entra a gestión de usuarios ni settings de LLM
    for path in ("/admin/users", "/admin/settings/llm"):
        r = editor.get(path, allow_redirects=False)
        if r.status_code == 403:
            rep.ok(f"editor {path} -> 403")
        elif is_5xx(r.status_code):
            rep.bug(f"editor {path} -> {r.status_code}")
        elif r.status_code == 200:
            rep.bug(f"editor {path} -> 200 (acceso indebido)")
        else:
            rep.warn(f"editor {path} -> {r.status_code} (ni 200 ni 403)")

    # editor intenta crear usuario (permiso users.manage)
    r = editor.post_form("/admin/users", {
        "username": "intruso_editor", "password": "Xx1!aaaa", "password_confirm": "Xx1!aaaa",
        "role": "admin",
    })
    if is_5xx(r.status_code):
        rep.bug(f"editor POST /admin/users -> {r.status_code}")
    elif r.status_code == 403:
        rep.ok("editor POST /admin/users -> 403")
    elif r.status_code in (302, 303):
        loc = r.headers.get("Location") or ""
        if "error=1" in loc or "message=" in loc:
            rep.ok(f"editor POST /admin/users -> redirect con error ({'403-redirect'})")
        else:
            rep.bug(f"editor POST /admin/users -> redirect sin error: {loc}")
    else:
        rep.warn(f"editor POST /admin/users -> {r.status_code}")

    # IDOR: editor intenta aprobar el draft seed de admin.
    adm = Client("10.90.9.1")
    adm.login(ADMIN_USER, PASSWORD)
    r = adm.get("/admin/review")
    seed_id = None
    if "GAUNTLET_SEED_DRAFT" in r.text:
        m = re.search(r"/admin/review/(\d+)", r.text)
        if m:
            seed_id = m.group(1)
    if seed_id:
        r = editor.post_form(f"/admin/review/{seed_id}/approve", allow_redirects=False)
        if is_5xx(r.status_code):
            rep.bug(f"editor approve draft admin -> {r.status_code}")
        else:
            loc = r.headers.get("Location") or ""
            body_hint = "Requiere aprobación" in loc or "Solo un administrador" in loc or "error=1" in loc
            if body_hint or r.status_code in (302, 303, 403):
                rep.ok("editor approve draft ajeno -> denegado (no publica)")
            else:
                rep.bug(f"editor approve draft ajeno -> respuesta inesperada {r.status_code} {loc[:80]}")
        # el editor solo marca approved_by; el status NO debe ser 'approved'.
        r = adm.get(f"/admin/review/{seed_id}")
        if is_5xx(r.status_code):
            rep.bug(f"admin relee draft tras intento editor -> {r.status_code}")
        elif 'value="approved"' in r.text or ">approved<" in r.text.lower():
            rep.bug("editor logró dejar el draft en status approved (IDOR)")
        else:
            rep.ok("status del draft sigue sin ser 'approved' tras intento del editor")
    else:
        rep.warn("draft seed no encontrado para IDOR")

    # editor intenta borrar campañas (permiso?) — crear una y borrarla
    r = editor.post_form("/admin/campaigns", {"name": "EDITOR_OWNED"})
    loc = r.headers.get("Location") or ""
    m = re.search(r"/admin/campaigns/(\d+)", loc)
    if m:
        cid = m.group(1)
        d = editor.post_form(f"/admin/campaigns/{cid}/delete")
        if is_5xx(d.status_code):
            rep.bug(f"editor delete own campaign -> {d.status_code}")
        else:
            rep.ok(f"editor delete own campaign -> {d.status_code} (sin 5xx)")
    else:
        rep.warn("editor no pudo crear campaña propia (puede ser permiso, verificar)")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
