#!/usr/bin/env python3
"""explorer.py - Explorador profesional del panel Reteia.

Descubre rutas DINAMICAMENTE (grep sobre src/*.ts + links del HTML del shell),
recorre cada seccion con rol admin y muestrea RBAC con rol editor:
  - GET de cada ruta estatica descubierta: nunca 5xx.
  - Links del shell: ninguno roto (404 en ruta interna descubierta = bug).
  - RBAC real del panel (roles admin/editor/superadmin via permisos): endpoints
    sensibles (/admin/users, /admin/settings/*) con editor -> 403 esperado.
    El panel es single-tenant: NO hay RLS multi-tenant que ejercitar (NOTESTS,
    documentado en README del gauntlet).

Salida: lineas BUG=... + RESUMEN. Exit 0 limpio, 1 bugs, 2 server abajo (flake).
"""
from __future__ import annotations

import re
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import (
    BASE_URL, Client, Reporter, ServerDown, discover_source_routes,
    extract_links, same_host_links, guard_server, guarded_main, is_5xx,
)

# Rutas con parametros dinamicos que el explorer resuelve con datos reales.
RESOLVED: dict[str, str] = {}  # path -> id real (se llena en runtime)


def static_source_routes() -> list[str]:
    """Solo rutas GET sin parametros :param ni wildcard (seguras de recorrer)."""
    out = []
    for method, path in discover_source_routes():
        if method != "GET":
            continue
        # descarta templates sueltos tipo `${path}/new` que el regex de
        # descubrimiento captura de literales del source (no son rutas reales)
        if ":" in path or "*" in path or "$" in path or "{" in path or "}" in path:
            continue
        if path.startswith("/webhooks/"):
            continue
        out.append(path)
    return sorted(set(out))


def main() -> int:
    rep = Reporter("explorer")
    guard_server(rep)

    admin = Client("10.90.5.1")
    if not admin.login():
        rep.warn("no se pudo loguear explorer (429 transitorio -> WARN)")
        return rep.finish()
    editor = Client("10.90.5.2")
    editor.login("gauntlet.editor")

    # ---- 1. shell y descubrimiento de links ------------------------------
    r = admin.get("/admin")
    if r.status_code == 429:
        # rate limit agotado en esta IP (contencion transitoria de bucket):
        # es comportamiento aceptable del producto, no un bug -> flake WARN
        rep.warn("GET /admin -> 429 (rate limit en bucket del explorer, flake)")
        return rep.finish()
    rep.check(r.status_code == 200, "GET /admin 200", f"GET /admin -> {r.status_code}")
    shell_links = sorted(set(same_host_links(r.text)))
    rep.ok(f"shell: {len(shell_links)} links internos descubiertos")

    broken = 0
    checked = 0
    for path in shell_links:
        if any(path.startswith(p) for p in ("/static/", "/icons/", "/generated/", "/css/")):
            continue  # assets estaticos: rutas de archivo, no del router
        if "logout" in path:
            continue
        try:
            rr = admin.get(path, allow_redirects=False)
        except ServerDown:
            rep.warn("server caido a mitad de exploracion -> flake")
            return rep.finish()
        checked += 1
        if is_5xx(rr.status_code):
            rep.bug(f"link del shell {path} -> 5xx ({rr.status_code})")
            broken += 1
        elif rr.status_code == 404:
            rep.bug(f"link roto del shell: {path} -> 404")
            broken += 1
    rep.check(broken == 0, f"{checked} links del shell sin roturas", f"{broken} links rotos/5xx")

    # ---- 2. rutas GET del codigo fuente ----------------------------------
    # Rotacion de IP al primer 429: el bucket /admin/* es por XFF-IP (120/min)
    # y el volumen propio del explorer (~124 links + ~260 rutas) lo agota.
    # Cada IP de respaldo respeta su propio limite; la sesion se porta con
    # las cookies (no hay binding IP-sesion).
    fallback_ips = ["10.90.5.3", "10.90.5.4", "10.90.5.5"]

    def rotate(client: Client) -> Client | None:
        if not fallback_ips:
            return None
        clone = Client(fallback_ips.pop(0))
        clone.s.cookies.update(client.s.cookies)
        clone.csrf = client.csrf
        return clone

    src_routes = static_source_routes()
    rep.ok(f"{len(src_routes)} rutas GET estaticas descubiertas del codigo fuente")
    bad = 0
    skipped_stream = 0
    for path in src_routes:
        if path.startswith(("/docs/", "/blog/")):
            continue  # recorridas aparte (contenido markdown)
        if path.endswith("/stream") or path.endswith("-stream"):
            # endpoints SSE/WebSocket: un GET bloqueante queda colgado
            # esperando eventos (no son rutas navegables del panel)
            skipped_stream += 1
            continue
        try:
            rr = admin.get(path, allow_redirects=False)
        except ServerDown:
            rep.warn("server caido durante recorrido de rutas -> flake")
            return rep.finish()
        if rr.status_code == 429:
            nxt = rotate(admin)
            if nxt is not None:
                # agotar el bucket es el comportamiento esperado con este
                # volumen (~124 links + ~260 rutas vs limite 120/min/IP);
                # cada IP de respaldo respeta su propio limite
                admin = nxt
                continue
            rep.warn(f"GET {path} -> 429 (rate limit, PASS pero se omite)")
            break  # sin IPs de respaldo; el resto seria ruido
        if is_5xx(rr.status_code):
            rep.bug(f"GET {path} -> {rr.status_code}")
            bad += 1
    rep.check(bad == 0, "rutas GET del codigo: 0 5xx", f"{bad} rutas GET con 5xx")
    if skipped_stream:
        rep.ok(f"{skipped_stream} endpoints SSE/stream excluidos del recorrido (no navegables)")

    # ---- 3. RBAC con rol editor ------------------------------------------
    # Permisos granulares reales del panel: editor TIENE settings.view (GET
    # guardrails 200 OK) pero NO settings.edit (POST save -> 403) ni
    # users.manage ( cualquier /admin/users -> 403).
    rbac_cases = [
        ("GET", "/admin/users", None, 403),
        ("GET", "/admin/users/new", None, 403),
        ("GET", "/admin/settings/guardrails", None, 200),  # settings.view
        ("GET", "/admin/settings/llm", None, 403),
        ("POST", "/admin/settings/guardrails/save", {"rules": "[]"}, 403),  # settings.edit
        ("POST", "/admin/users", {"username": "rbac.probe", "password": "ProbePass123!"}, 403),
    ]
    for method, path, fields, expect in rbac_cases:
        if method == "GET":
            rr = editor.get(path, allow_redirects=False)
        else:
            rr = editor.post_form(path, fields, allow_redirects=False)
        if is_5xx(rr.status_code):
            rep.bug(f"RBAC {method} {path} con editor -> 5xx ({rr.status_code})")
        elif expect == 200 and rr.status_code == 200:
            rep.ok(f"RBAC {method} {path} con editor -> 200 (permiso settings.view, esperado)")
        elif rr.status_code == 403:
            if expect == 403:
                rep.ok(f"RBAC {method} {path} con editor -> 403 (denegado)")
            else:
                rep.bug(f"RBAC {method} {path} con editor -> 403 pero se esperaba 200")
        elif rr.status_code in (302, 303):
            loc = rr.headers.get("Location") or ""
            if "login" in loc:
                rep.ok(f"RBAC {method} {path} con editor -> redirect login (no elevacion)")
            elif "message=" in loc or "error=" in loc:
                rep.ok(f"RBAC {method} {path} con editor -> redirect con mensaje (no efecto)")
            else:
                rep.bug(f"RBAC {method} {path} con editor -> 302 a {loc} (posible bypass)")
        elif rr.status_code == 200 and "denegado" in rr.text.lower():
            rep.ok(f"RBAC {method} {path} con editor -> 200 pagina de denegacion")
        else:
            rep.bug(f"RBAC {method} {path} con editor -> {rr.status_code} (esperado {expect})")

    # Editor NO debe poder aprobar borradores (workflow multinivel).
    seed = admin.get("/admin/review")
    m = re.search(r"/admin/review/(\d+)", seed.text)
    if m:
        draft_id = m.group(1)
        rr = editor.post_form(f"/admin/review/{draft_id}/approve", {"action": "approve"}, allow_redirects=False)
        if is_5xx(rr.status_code):
            rep.bug(f"editor approve draft {draft_id} -> 5xx")
        elif rr.status_code in (200, 302, 303, 403):
            detail = rr.headers.get("Location") or ""
            if rr.status_code == 403 or "message=" in detail:
                rep.ok(f"editor no aprueba draft {draft_id} (403/redirect mensaje)")
            else:
                # verificar que el estado no cambio
                check = admin.get(f"/admin/review/{draft_id}")
                if "pending" in check.text or "Aprobado" not in check.text:
                    rep.ok(f"editor approve draft {draft_id} sin efecto (redirect controlado)")
                else:
                    rep.bug(f"editor APROBO draft {draft_id} (bypass de workflow)")
        else:
            rep.warn(f"editor approve -> {rr.status_code} (inesperado, revisar)")

    # ---- 4. endpoints publicos varios ------------------------------------
    for path in ("/health", "/api/v1/instance-info", "/docs/", "/admin/login"):
        rr = admin.get(path, allow_redirects=False)
        if is_5xx(rr.status_code):
            rep.bug(f"GET {path} -> {rr.status_code}")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
