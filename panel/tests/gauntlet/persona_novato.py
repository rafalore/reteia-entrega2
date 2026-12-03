"""persona_novato.py - Usuario novato: campos vacíos, tipos incorrectos, orden equivocado.

Ópticas: correctitud, datos-limite. IP propia 10.90.1.1.
Invariante: ninguna entrada del novato debe producir 5xx; la validación debe
responder con error visible (4xx o 200 HTML con mensaje de error) y nunca
crear datos rotos ni ejecutar la acción.
"""
from __future__ import annotations

import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from lib.gclient import Client, Reporter, guard_server, guarded_main, is_5xx

IP = "10.90.1.1"
NAME = "persona_novato"


def has_error_marker(html: str) -> bool:
    low = html.lower()
    return any(k in low for k in ("error", "obligatorio", "inválid", "invalid", "demasiado"))


def main() -> int:
    rep = Reporter(NAME)
    guard_server(rep)
    c = Client(IP)
    if not c.login():
        rep.warn("login falló (¿seed corrido?)")
        return rep.finish()

    # --- /admin/generate: validación de formulario ----------------------
    base_fields = {
        "topic": "tema de prueba del novato",
        "format": "post",
        "tone": "profesional",
        "keywords": "",
        "target": "",
    }

    # 1. topic vacío
    r = c.post_form("/admin/generate", {**base_fields, "topic": ""})
    if is_5xx(r.status_code):
        rep.bug(f"generate topic vacío -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("generate topic vacío -> 200 con mensaje de error")
    else:
        rep.bug(f"generate topic vacío -> status {r.status_code} sin mensaje de error")

    # 2. topic de 501 chars (límite 500)
    r = c.post_form("/admin/generate", {**base_fields, "topic": "x" * 501})
    if is_5xx(r.status_code):
        rep.bug(f"generate topic 501 chars -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("generate topic 501 chars -> rechazado con mensaje")
    else:
        rep.bug(f"generate topic 501 chars -> status {r.status_code} sin mensaje de error")

    # 3. format inválido (enum)
    r = c.post_form("/admin/generate", {**base_fields, "format": "banana"})
    if is_5xx(r.status_code):
        rep.bug(f"generate format inválido -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("generate format inválido -> rechazado con mensaje")
    else:
        rep.bug(f"generate format inválido -> status {r.status_code} sin mensaje de error")

    # 4. tone inválido (enum)
    r = c.post_form("/admin/generate", {**base_fields, "tone": "gritado"})
    if is_5xx(r.status_code):
        rep.bug(f"generate tone inválido -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("generate tone inválido -> rechazado con mensaje")
    else:
        rep.bug(f"generate tone inválido -> status {r.status_code} sin mensaje de error")

    # 5. campos en orden equivocado / tipos raros (valores repetidos tipo array)
    r = c.req("POST", "/admin/generate", data=[("topic", ""), ("format", "post"), ("format", "article"), ("tone", "profesional")])
    if is_5xx(r.status_code):
        rep.bug(f"generate campos duplicados/orden -> {r.status_code}")
    else:
        rep.ok(f"generate campos duplicados/orden -> {r.status_code} (sin 5xx)")

    # 6. body completamente vacío
    r = c.post_form("/admin/generate", {})
    if is_5xx(r.status_code):
        rep.bug(f"generate body vacío -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("generate body vacío -> rechazado con mensaje")
    else:
        rep.bug(f"generate body vacío -> status {r.status_code} sin mensaje de error")

    # --- /admin/campaigns ------------------------------------------------
    # 7. nombre vacío
    r = c.post_form("/admin/campaigns", {"name": "", "desired_posts": "5"})
    if is_5xx(r.status_code):
        rep.bug(f"campaign nombre vacío -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("campaign nombre vacío -> 200 con mensaje de error")
    else:
        rep.bug(f"campaign nombre vacío -> status {r.status_code} sin mensaje de error")

    # 8. desired_posts con texto (degradar a default, no romper)
    r = c.post_form("/admin/campaigns", {"name": "", "desired_posts": "cinco"})
    if is_5xx(r.status_code):
        rep.bug(f"campaign desired_posts texto -> {r.status_code}")
    else:
        rep.ok(f"campaign desired_posts texto -> {r.status_code} (sin 5xx)")

    # --- /admin/influencers ----------------------------------------------
    # 9. nombre vacío
    r = c.post_form("/admin/influencers", {"name": "", "email": "no-es-email"})
    if is_5xx(r.status_code):
        rep.bug(f"influencer nombre vacío -> {r.status_code}")
    elif r.status_code == 200 and has_error_marker(r.text):
        rep.ok("influencer nombre vacío -> 200 con mensaje de error")
    else:
        rep.bug(f"influencer nombre vacío -> status {r.status_code} sin mensaje de error")

    # --- /admin/utm/create ------------------------------------------------
    # 10. faltan campos obligatorios
    r = c.post_form("/admin/utm/create", {"base_url": "https://example.com"})
    if is_5xx(r.status_code):
        rep.bug(f"utm incompleto -> {r.status_code}")
    else:
        rep.ok(f"utm incompleto -> {r.status_code} (redirect con mensaje, sin 5xx)")

    # --- JSON malformado contra endpoint JSON ------------------------------
    # 11. guardrail tester con JSON roto
    r = c.req("POST", "/admin/settings/guardrails/test",
              data=b'{"prompt": "hola", ', headers={"Content-Type": "application/json"})
    if is_5xx(r.status_code):
        rep.bug(f"guardrails/test JSON malformado -> {r.status_code}")
    else:
        rep.ok(f"guardrails/test JSON malformado -> {r.status_code} (sin 5xx)")

    # 12. double submit de creación de campaña (doble click): no debe 5xx
    # ni crear estado inconsistente; duplicado de nombre es aceptable (sin dedup).
    r1 = c.post_form("/admin/campaigns", {"name": "NOVATO_DOUBLE_SUBMIT"})
    r2 = c.post_form("/admin/campaigns", {"name": "NOVATO_DOUBLE_SUBMIT"})
    if is_5xx(r1.status_code) or is_5xx(r2.status_code):
        rep.bug(f"campaign double submit -> {r1.status_code}/{r2.status_code}")
    else:
        rep.ok("campaign double submit -> ambas respondidas sin 5xx")

    # Limpieza: el redirect de cada create expone el id de la campaña creada.
    import re
    for resp in (r1, r2):
        loc = resp.headers.get("Location") or ""
        m = re.search(r"/admin/campaigns/(\d+)", loc)
        if m:
            d = c.post_form(f"/admin/campaigns/{m.group(1)}/delete")
            if is_5xx(d.status_code):
                rep.bug(f"cleanup campaign {m.group(1)} -> {d.status_code}")

    return rep.finish()


if __name__ == "__main__":
    sys.exit(guarded_main(main))
