"""persona_bughunter.py - Cazador de bugs: límites, ids inválidos, estados.

Ópticas: datos-limite, orden-inverso, timeout. IP propia 10.90.4.1.
Invariante: boundary inputs (1/500/501 chars), ids inexistentes o no numéricos,
transiciones de estado inválidas y uploads fuera de spec nunca producen 5xx;
los rechazos deben ser limpios (4xx o 200 con mensaje de error).
"""
from __future__ import annotations

import io
import re
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx

IP = "10.90.4.1"
NAME = "persona_bughunter"


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)
    c = Client(IP, timeout=30.0)
    if not c.login():
        rep.warn("login falló (¿seed corrido?)")
        return rep.finish()

    base = {"topic": "t", "format": "post", "tone": "profesional", "keywords": "", "target": ""}

    # --- boundary topic: 1 char (válido), 500 (válido), 501 (inválido) ---
    # Nota: los válidos disparan generación real de LLM; para no pagar ese
    # costo dos veces, el válido de 500 se asume cubierto por personas con
    # generación. Aquí solo verificamos 501 y validación de enums.
    r = c.post_form("/admin/generate", {**base, "topic": "x" * 501})
    if is_5xx(r.status_code):
        rep.bug(f"generate topic 501 -> {r.status_code}")
    elif r.status_code == 200 and ("demasiado" in r.text.lower() or "error" in r.text.lower()):
        rep.ok("generate topic 501 chars -> rechazado con mensaje")
    else:
        rep.bug(f"generate topic 501 chars -> {r.status_code} sin mensaje claro")

    # --- keyword de 501 chars (límite 500)
    r = c.post_form("/admin/generate", {**base, "keywords": "k" * 501})
    if is_5xx(r.status_code):
        rep.bug(f"generate keywords 501 -> {r.status_code}")
    elif r.status_code == 200 and ("demasiado" in r.text.lower() or "error" in r.text.lower()):
        rep.ok("generate keywords 501 chars -> rechazado con mensaje")
    else:
        rep.bug(f"generate keywords 501 chars -> {r.status_code} sin mensaje claro")

    # --- ids inexistentes / no numéricos ---------------------------------
    # review de id inexistente
    r = c.get("/admin/review/999999999")
    if is_5xx(r.status_code):
        rep.bug(f"GET review id inexistente -> {r.status_code}")
    else:
        rep.ok(f"GET review/999999999 -> {r.status_code} (sin 5xx)")

    # approve de id inexistente (admin)
    r = c.post_form("/admin/review/999999999/approve")
    if is_5xx(r.status_code):
        rep.bug(f"approve id inexistente -> {r.status_code}")
    else:
        rep.ok(f"approve id inexistente -> {r.status_code} (sin 5xx)")

    # campaign id no numérico
    r = c.get("/admin/campaigns/abc")
    if is_5xx(r.status_code):
        rep.bug(f"GET campaign/abc -> {r.status_code}")
    else:
        rep.ok(f"GET campaign/abc -> {r.status_code} (sin 5xx)")

    # campaign id inexistente
    r = c.get("/admin/campaigns/999999999")
    if is_5xx(r.status_code):
        rep.bug(f"GET campaign inexistente -> {r.status_code}")
    else:
        rep.ok(f"GET campaign/999999999 -> {r.status_code} (sin 5xx)")

    # influencer id negativo / enorme
    for bad in ("-1", "99999999999999999999"):
        r = c.get(f"/admin/influencers/{bad}")
        if is_5xx(r.status_code):
            rep.bug(f"GET influencer/{bad} -> {r.status_code}")
        else:
            rep.ok(f"GET influencer/{bad} -> {r.status_code} (sin 5xx)")

    # delete de campaign ajena/inexistente
    r = c.post_form("/admin/campaigns/999999999/delete")
    if is_5xx(r.status_code):
        rep.bug(f"delete campaign inexistente -> {r.status_code}")
    else:
        rep.ok(f"delete campaign inexistente -> {r.status_code} (sin 5xx)")

    # --- locks acquire/release con payloads raros -------------------------
    r = c.post_json("/admin/api/locks/acquire", {"resource": "", "ttl": -5})
    if is_5xx(r.status_code):
        rep.bug(f"locks/acquire payload raro -> {r.status_code}")
    else:
        rep.ok(f"locks/acquire payload raro -> {r.status_code} (sin 5xx)")

    # --- upload-image: sin archivo, no-imagen, y >5MB ---------------------
    r = c.post_form("/admin/upload-image", {"slug": "test"})
    if is_5xx(r.status_code):
        rep.bug(f"upload sin archivo -> {r.status_code}")
    elif r.status_code == 400:
        rep.ok("upload sin archivo -> 400")
    else:
        rep.bug(f"upload sin archivo -> {r.status_code} (esperado 400)")

    # no-imagen: texto disfrazado de png
    fake = io.BytesIO(b"definitely not a png image, just text " * 50)
    r = c.req("POST", "/admin/upload-image",
              files={"image": ("evil.png", fake, "image/png")},
              data={"slug": "bughunter", "_csrf": c.csrf})
    if is_5xx(r.status_code):
        rep.bug(f"upload no-imagen -> {r.status_code}")
    elif r.status_code == 200 and '"success":false' in r.text.replace(" ", ""):
        rep.ok("upload no-imagen -> 200 success:false (rechazado limpio)")
    else:
        rep.bug(f"upload no-imagen -> {r.status_code} body inesperado: {r.text[:120]}")

    # >5MB: PNG sintético de 6MB (bytes estables)
    big = io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"A" * (6 * 1024 * 1024))
    r = c.req("POST", "/admin/upload-image",
              files={"image": ("big.png", big, "image/png")},
              data={"slug": "bughunter", "_csrf": c.csrf}, timeout=45.0)
    if is_5xx(r.status_code):
        rep.bug(f"upload >5MB -> {r.status_code}")
    elif r.status_code == 200 and "muy grande" in r.text:
        rep.ok("upload 6MB -> rechazado por tamaño (mensaje claro)")
    else:
        rep.bug(f"upload >5MB -> {r.status_code} body: {r.text[:120]}")

    # --- transición de estado inválida en campaña --------------------------
    cid = None
    for attempt in range(3):
        r = c.post_form("/admin/campaigns", {"name": "BUG_STATE_TEST", "desired_posts": "3"},
                        allow_redirects=False)
        loc = r.headers.get("Location") or ""
        m = re.search(r"/admin/campaigns/(\d+)", loc)
        if m:
            cid = m.group(1)
            break
        if is_5xx(r.status_code):
            rep.bug(f"create BUG_STATE_TEST intento {attempt + 1} -> {r.status_code}")
            break
    if cid:
        r = c.post_form(f"/admin/campaigns/{cid}/status", {"status": "estado_que_no_existe"})
        if is_5xx(r.status_code):
            rep.bug(f"campaign status inválido -> {r.status_code}")
        else:
            rep.ok(f"campaign status inválido -> {r.status_code} (rechazado sin 5xx)")
        d = c.post_form(f"/admin/campaigns/{cid}/delete")
        if is_5xx(d.status_code):
            rep.bug(f"cleanup BUG_STATE_TEST -> {d.status_code}")
    else:
        rep.warn("no se pudo crear campaña BUG_STATE_TEST")

    # --- generación con topic de exactamente 500 chars (válido, boundary) --
    # Un solo LLM call por ronda para validar el boundary aceptado; puede
    # tardar: timeout 90s. Si el LLM no responde, el server debe degradar
    # con mensaje de error (200 con error), jamás 5xx.
    cc = Client(IP, timeout=90.0)
    cc.login()
    topic500 = "Tema de prueba boundary" * 21 + "abcdefghijklmnopq"  # exacto 500
    assert len(topic500) == 500
    r = cc.post_form("/admin/generate", {**base, "topic": topic500})
    if is_5xx(r.status_code):
        rep.bug(f"generate topic 500 chars -> {r.status_code}")
    elif r.status_code in (302, 303):
        rep.ok("generate topic ~500 chars -> aceptado (redirect a job)")
    elif r.status_code == 200:
        rep.ok("generate topic ~500 chars -> 200 (job creado o error controlado)")
    else:
        rep.bug(f"generate topic 500 chars -> {r.status_code} inesperado")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
