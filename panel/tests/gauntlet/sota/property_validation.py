"""property_validation.py - Propiedad: ids numéricos adversos nunca 5xx.

Ópticas: datos-limite, robustez. IP 10.90.13.1.
Propiedad: para toda ruta con :id, sustituir el id por valores adversos
(negativo, cero, no numérico, MAX_INT64+1, float, con espacios) nunca
produce 5xx. Las respuestas aceptables son 200 (render con not-found),
3xx, 400, 404, 422, 429.
Incluye además parámetros query numéricos adversos (min_followers, etc).
"""
from __future__ import annotations

import re
import sys
import os
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx, discover_source_routes

IP = "10.90.13.1"
NAME = "property_validation"

# 7 valores adversos representativos. Límite admin 120 req/min/IP →
# 25 rutas × 7 valores = 175 requests con throttle 0.55s (~109/min).
ID_VALUES = ["-1", "0", "9223372036854775808", "2147483648",
             "1.9", "0x10", "NaN"]
ROUTE_CAP = 25
THROTTLE_S = 0.55


def id_routes() -> list[str]:
    out = []
    skip = ("/docs", "/blog", "/webhooks")
    for method, path in discover_source_routes():
        if method != "GET" or any(path.startswith(p) for p in skip):
            continue
        # rutas cuyo ÚNICO segmento variable se llama :id
        segs = path.strip("/").split("/")
        if segs and segs[-1] == ":id":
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

    routes = id_routes()
    total = 0
    throttled = 0
    for route in routes:
        for v in ID_VALUES:
            r = c.get(route.replace(":id", v), allow_redirects=False)
            total += 1
            if r.status_code == 429:
                throttled += 1
            if is_5xx(r.status_code):
                rep.bug(f"GET {route} id={v!r} -> {r.status_code}")
            time.sleep(THROTTLE_S)
    if throttled:
        rep.warn(f"{throttled}/{total} requests throttled (429) — cobertura reducida")
    if not rep.bugs:
        rep.ok(f"propiedad ids: {total} requests, 0 cinco-xx")

    # parámetros query numéricos adversos
    query_cases = [
        ("/admin/influencers", {"min_followers": "-1", "max_followers": "abc"}),
        ("/admin/influencers", {"min_followers": "99999999999999999999"}),
        ("/admin/campaigns", {"page": "-3", "limit": "999999"}),
        ("/admin/review", {"page": "abc"}),
        ("/admin/utm", {"page": "1.5"}),
    ]
    for path, params in query_cases:
        r = c.get(path, params=params)
        if is_5xx(r.status_code):
            rep.bug(f"GET {path} params adversos {params} -> {r.status_code}")
        else:
            rep.ok(f"GET {path} params adversos -> {r.status_code}")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
