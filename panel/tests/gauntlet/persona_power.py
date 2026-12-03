"""persona_power.py - Usuario power: bulk concurrente de creaciones.

Ópticas: concurrencia, agotamiento. IP propia 10.90.3.1.
Invariante: 20 creates concurrentes de campañas + 10 de influencers deben
todos completar (2xx/3xx) sin 5xx ni timeouts, y el conteo creado debe ser
exacto (los que respondieron OK existen; ninguno se pierde ni se duplica).
"""
from __future__ import annotations

import re
import sys
import os
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx

IP = "10.90.3.1"
NAME = "persona_power"
N_CAMPAIGNS = 20
N_INFLUENCERS = 10


def clone_with_session(src: Client) -> Client:
    """Copia la sesión autenticada a un Client nuevo (uso concurrente de
    cookies ya fijas; evita N logins que saturan el límite de 10/min)."""
    cc = Client(src.ip, timeout=30.0)
    for cookie in src.s.cookies:
        cc.s.cookies.set(cookie.name, cookie.value, domain=cookie.domain)
    cc.csrf = src.csrf
    return cc


def make_campaign(i: int, src: Client):
    cc = clone_with_session(src)
    r = cc.post_form("/admin/campaigns", {
        "name": f"POWER_BULK_{i:02d}",
        "desired_posts": "5",
        "description": f"campaña bulk {i}",
    }, allow_redirects=False)
    loc = r.headers.get("Location") or ""
    m = re.search(r"/admin/campaigns/(\d+)", loc)
    return i, r.status_code, (m.group(1) if m else None)


def make_influencer(i: int, src: Client):
    cc = clone_with_session(src)
    r = cc.post_form("/admin/influencers", {
        "name": f"POWER_INFLUENCER_{i:02d}",
        "email": f"power{i}@example.com",
        "niche": "tech",
        "status": "prospect",
    }, allow_redirects=False)
    loc = r.headers.get("Location") or ""
    m = re.search(r"/admin/influencers/(\d+)", loc)
    return i, r.status_code, (m.group(1) if m else None)


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)
    probe = Client(IP)
    if not probe.login():
        rep.warn("login falló (¿seed corrido?)")
        return rep.finish()

    campaign_ids: dict[int, str] = {}
    failures: list[str] = []

    # --- bulk de 20 campañas concurrentes
    with ThreadPoolExecutor(max_workers=10) as ex:
        futs = [ex.submit(make_campaign, i, probe) for i in range(N_CAMPAIGNS)]
        for f in as_completed(futs):
            i, code, cid = f.result()
            if is_5xx(code):
                failures.append(f"campaign {i} -> {code}")
            if cid:
                campaign_ids[i] = cid

    created = len(campaign_ids)
    if failures:
        for msg in failures:
            rep.bug(f"bulk campaign: {msg}")
    elif created == N_CAMPAIGNS:
        rep.ok(f"bulk {N_CAMPAIGNS} campañas concurrentes -> {created} creadas, 0 fallos")
    else:
        rep.bug(f"bulk campaigns: solo {created}/{N_CAMPAIGNS} devolvieron id ({failures})")

    # --- bulk de 10 influencers concurrentes
    infl_ids: dict[int, str] = {}
    infl_failures: list[str] = []
    with ThreadPoolExecutor(max_workers=10) as ex:
        futs = [ex.submit(make_influencer, i, probe) for i in range(N_INFLUENCERS)]
        for f in as_completed(futs):
            i, code, iid = f.result()
            if is_5xx(code):
                infl_failures.append(f"influencer {i} -> {code}")
            if iid:
                infl_ids[i] = iid
    if infl_failures:
        for msg in infl_failures:
            rep.bug(f"bulk influencer: {msg}")
    elif len(infl_ids) == N_INFLUENCERS:
        rep.ok(f"bulk {N_INFLUENCERS} influencers concurrentes -> {len(infl_ids)} creados")
    else:
        rep.bug(f"bulk influencers: solo {len(infl_ids)}/{N_INFLUENCERS} devolvieron id")

    # --- verificación de persistencia: releer la lista y contar los POWER_BULK
    r = probe.get("/admin/campaigns")
    if r.status_code == 200:
        n_names = len(re.findall(r"POWER_BULK_", r.text))
        if n_names >= N_CAMPAIGNS:
            rep.ok(f"lista /admin/campaigns muestra {n_names} POWER_BULK (persistencia OK)")
        else:
            rep.bug(f"lista muestra {n_names} POWER_BULK, se crearon {N_CAMPAIGNS}")
    else:
        rep.warn(f"no se pudo verificar lista campaigns ({r.status_code})")

    # --- cleanup masivo (los deletes son secuenciales; 30 < 120 req/min)
    for i, cid in sorted(campaign_ids.items()):
        d = probe.post_form(f"/admin/campaigns/{cid}/delete")
        if is_5xx(d.status_code):
            rep.bug(f"cleanup campaign POWER_BULK_{i:02d} -> {d.status_code}")
    for i, iid in sorted(infl_ids.items()):
        d = probe.post_form(f"/admin/influencers/{iid}/delete")
        if is_5xx(d.status_code):
            rep.bug(f"cleanup influencer {i} -> {d.status_code}")
    rep.ok(f"cleanup: {len(campaign_ids)} campaigns + {len(infl_ids)} influencers borrados")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
