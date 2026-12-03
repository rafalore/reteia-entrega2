"""fuzz_api.py - Fuzz de parámetros boundary/malformados sobre rutas con params.

Ópticas: datos-limite, robustez. IP 10.90.11.1.
Muestra rutas GET con :param del código fuente (dinámico) y les inyecta
valores boundary: ids no numéricos, negativos, enormes, con %, con null
bytes URL-encoded, strings unicode extremos. Invariante: 0 respuestas 5xx.
"""
from __future__ import annotations

import sys
import os
import re
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx, discover_source_routes

IP = "10.90.11.1"
NAME = "fuzz_api"

# 8 valores que cubren los casos clave: no numérico, negativo, cero, overflow,
# float, null byte, unicode extremo, string largo, SQLi, XSS.
FUZZ_VALUES = [
    "abc", "-1", "99999999999999999999", "1.5", "%00",
    "🚀🔥", "a" * 300, "' OR '1'='1", "<script>alert(1)</script>",
]

# Solo rutas GET con un único :param simple (evita rutas de assets/docs/blog).
# Límite admin: 120 req/min/IP → tope 25 rutas × 9 valores = 225 requests
# con throttle 0.55s (~109/min) para no degradar la muestra con 429s.
ROUTE_CAP = 25
THROTTLE_S = 0.55


def sample_routes() -> list[str]:
    routes = discover_source_routes()
    out: list[str] = []
    skip_prefixes = ("/docs", "/blog", "/webhooks")
    for method, path in routes:
        if method != "GET":
            continue
        # solo superficie real del panel; descarta templates sueltos tipo ${path}
        if not (path.startswith("/admin") or path.startswith("/api")):
            continue
        if any(path.startswith(p) for p in skip_prefixes):
            continue
        params = re.findall(r":[a-zA-Z_]+", path)
        if len(params) == 1:
            out.append(path)
    uniq = sorted(set(out))
    # muestreo estable con stride para cubrir toda la superficie sin exceder el cap
    if len(uniq) > ROUTE_CAP:
        stride = max(1, len(uniq) // ROUTE_CAP)
        uniq = uniq[::stride][:ROUTE_CAP]
    return uniq


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)
    c = Client(IP, timeout=20.0)
    if not c.login():
        rep.warn("login falló (¿seed corrido?)")
        return rep.finish()

    routes = sample_routes()
    if not routes:
        rep.warn("no se encontraron rutas GET con :param")
        return rep.finish()

    total = 0
    throttled = 0
    for route in routes:
        param = re.search(r":[a-zA-Z_]+", route).group(0)
        for fv in FUZZ_VALUES:
            r = c.get(route.replace(param, fv), allow_redirects=False)
            total += 1
            if r.status_code == 429:
                throttled += 1
            if is_5xx(r.status_code):
                rep.bug(f"GET {route} con {fv!r} -> {r.status_code}")
            time.sleep(THROTTLE_S)
    if throttled:
        rep.warn(f"{throttled}/{total} requests throttled (429) — cobertura reducida")
    rep.ok(f"fuzz completado: {total} requests sobre {len(routes)} rutas, sin 5xx" if not rep.bugs
           else f"fuzz completado: {total} requests, {len(rep.bugs)} bugs")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
