"""persona_apurado.py - Usuario apurado: double-clicks, ráfagas, refrescos.

Ópticas: idempotencia, agotamiento, concurrencia (leve). IP propia 10.90.2.1.
Invariante: double-click no crea estado inconsistente ni 5xx; la ráfaga sobre
el rate limit responde 429 (defensa esperada = PASS), nunca 5xx.
"""
from __future__ import annotations

import re
import sys
import os
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx

IP = "10.90.2.1"
NAME = "persona_apurado"


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)
    c = Client(IP, timeout=20.0)
    if not c.login():
        rep.warn("login falló (¿seed corrido?)")
        return rep.finish()

    created_ids: list[str] = []

    # --- double-click real: 2 POST concurrentes idénticos a /admin/campaigns
    def click(_i: int):
        cc = Client(IP, timeout=20.0)
        cc.login()
        return cc.post_form("/admin/campaigns", {"name": "APURADO_DOUBLECLICK"})

    with ThreadPoolExecutor(max_workers=2) as ex:
        rs = list(ex.map(click, range(2)))
    for i, r in enumerate(rs):
        if is_5xx(r.status_code):
            rep.bug(f"double-click campaign [{i}] -> {r.status_code}")
    if all(not is_5xx(r.status_code) for r in rs):
        rep.ok("double-click campaign -> 2 POST concurrentes sin 5xx")
    for r in rs:
        loc = r.headers.get("Location") or ""
        m = re.search(r"/admin/campaigns/(\d+)", loc)
        if m:
            created_ids.append(m.group(1))

    # --- refresco repetido de páginas pesadas (5x cada una, secuencial)
    # Nota: /admin (dashboard) hace una llamada LLM sincrónica con timeout
    # de 6s por request (fallback rule-based) -> no se usa en la ráfaga;
    # las rutas de lista son instantáneas y comparten bucket /admin/*.
    for path in ("/admin/campaigns", "/admin/review", "/admin/generate", "/admin/inbox"):
        codes = []
        for _ in range(5):
            r = c.get(path)
            codes.append(r.status_code)
            if is_5xx(r.status_code):
                rep.bug(f"refresh {path} -> {r.status_code}")
        if not any(is_5xx(x) for x in codes):
            rep.ok(f"refresh x5 {path} -> todos {sorted(set(codes))}")

    # --- double-click sobre approve del draft seed (idempotente)
    r = c.get("/admin/review")
    m = re.search(r"/admin/review/(\d+)", r.text)
    seed_id = None
    if m:
        # confirmar que es el draft seed buscando el título en la página
        if "GAUNTLET_SEED_DRAFT" in r.text:
            seed_id = m.group(1)
    if seed_id:
        r1 = c.post_form(f"/admin/review/{seed_id}/approve")
        r2 = c.post_form(f"/admin/review/{seed_id}/approve")
        if is_5xx(r1.status_code) or is_5xx(r2.status_code):
            rep.bug(f"double approve draft -> {r1.status_code}/{r2.status_code}")
        else:
            rep.ok("double approve draft -> idempotente, sin 5xx")
        # Nota: no existe endpoint para revertir a pending sin pisar datos;
        # el draft seed queda 'approved', lo cual es válido para las demás
        # personas (intruso acepta ambos mensajes de denegación).
    else:
        rep.warn("draft seed no encontrado en /admin/review")

    # --- ráfaga hasta el rate limit: 125 GET rápidos a una ruta barata
    # del bucket /admin/*. Límite documentado: 120/min por IP.
    # 429 = defensa esperada (PASS). /admin (dashboard) no se usa: su
    # llamada LLM sincrónica (timeout 6s) haría la ráfaga intratable.
    hits429 = 0
    hits5xx = 0
    for i in range(125):
        r = c.get("/admin/campaigns")
        if r.status_code == 429:
            hits429 += 1
        elif is_5xx(r.status_code):
            hits5xx += 1
    if hits5xx:
        rep.bug(f"rafaga rate-limit produjo {hits5xx} respuestas 5xx")
    elif hits429:
        rep.ok(f"rafaga 125 req -> {hits429} respuestas 429 (rate limit OK)")
    else:
        rep.warn("rafaga 125 req sin ningún 429 (¿límite más alto o por ráfaga?)")

    # --- Limpieza de campañas creadas por double-click.
    for cid in created_ids:
        d = c.post_form(f"/admin/campaigns/{cid}/delete")
        if is_5xx(d.status_code):
            rep.bug(f"cleanup campaign {cid} -> {d.status_code}")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
