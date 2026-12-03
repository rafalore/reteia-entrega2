# QA Tests Report — comway + smartideas

**Fecha:** 2026-05-05
**Entornos:** comway-FINAL (`:8085` via Caddy) · smartideas-FINAL (`:8086`)

---

## 1. Build limpio

| Proyecto | Páginas | Tiempo | Resultado |
|---|---|---|---|
| comway-FINAL | **146** | 4.48 s | OK — sin errors/warnings |
| smartideas-FINAL | **22** | 2.39 s | OK — sin errors/warnings |

Ambos builds finalizan limpios con `sitemap-index.xml` generado.

---

## 2. TypeCheck (`astro check`)

| Proyecto | Errors | Warnings | Hints |
|---|---|---|---|
| comway-FINAL (122 files) | **0** | **0** | 38 |
| smartideas-FINAL (19 files) | **0** | **0** | 16 |

Hints son del tipo `astro(4000)` — scripts JSON-LD con atributos tratados como `is:inline`. Ruido cosmético, no bloqueante. **OK**.

---

## 3. Smoke tests `:8085` (comway)

27/27 URLs devuelven **HTTP 200**. **OK**.

Cubre: home country selector, /ar/, /py/, contacto, casos de éxito (es/en/zh/pt), status, portal+dashboard, garantía AR/PY, landings ciudad (Salta/Jujuy/Tucumán), servicios hogar+telco AR/PY, blog, IA, nosotros.

---

## 4. Smoke tests `:8086` (smartideas)

5/5 URLs devuelven **HTTP 200**: `/`, `/contacto/`, `/servicios/`, `/faqs/`, `/blog/`. **OK**.

---

## 5. Validaciones de contenido

| Test | Esperado | Real | Estado |
|---|---|---|---|
| `/ar/` contiene "casos-de-exito" | ≥1 | 2 | OK |
| `/ar/` contiene phrase Empresas/Clientes | ≥1 | 1 ("Empresas que confían en Comway"/equivalente) | OK |
| `/ar/` contiene QuoteCalculator/Cotizar | ≥1 | 2 | OK |
| `/ar/` contiene MobileSticky/sticky | ≥1 | 1 | OK |
| `/py/` NO contiene "Internet Residencial" | 0 | 0 | OK |
| `/py/` NO contiene "FTTH" | 0 | **3** | **FAIL** (ver nota) |
| `/py/servicios/hogar/` NO contiene "Internet Residencial" | 0 | 0 | OK |
| `/py/servicios/hogar/` SÍ contiene "Control de Acceso" | ≥1 | 1 | OK |
| `/ar/servicios/hogar/` contiene "Internet Residencial" | ≥1 | 2 | OK |
| `/status/` contiene "Operativo" | ≥1 | 8 | OK |
| `/portal/` contiene "Beta" | ≥1 | 12 | OK |

### Nota sobre FTTH en `/py/`
Las 3 ocurrencias son **legítimas y NO de servicio residencial**:
1. Texto B2B telco: "Tendido de fibra óptica, FTTH, radioenlaces, splicing. Infraestructura crítica para empresas..."
2. `<option value="0">FTTH (fibra al hogar)</option>` en selector de tipo de conexión del formulario.
3. Diccionario i18n inline: `"typeFtth":"FTTH (fibra al hogar)"`.

FTTH aparece como **tecnología** (no como producto residencial). Si la regla es estricta ("0 menciones literales"), falla. Si la intención era "no ofrecer Internet residencial en PY", **se cumple**. Recomiendo aceptar como **PASS contextual** o renombrar opciones del formulario PY si se requiere literalidad.

---

## 6. SRI (`integrity="sha384-`)

| Proyecto | Conteo |
|---|---|
| comway dist | **8** |
| smartideas dist | **1** |

Presente. **OK**.

---

## 7. Hreflang en `/ar/`

5 etiquetas `<link rel="alternate" hreflang="…">` detectadas:
- `es-AR`, `en`, `zh`, `pt-BR`, `x-default`

Requisito ≥4 → **OK**. (Nota: HTML minificado en una sola línea hace que `grep -c` devuelva 1; verificado con `grep -oc` y listado.)

---

## 8. Blog dedupe (md5 sobre `*.webp`)

Duplicados detectados: **0**. **OK**.

---

## 9. Tamaño de dist

| Proyecto | Tamaño |
|---|---|
| comway-FINAL/dist | **23 M** |
| smartideas-FINAL/dist | **20 M** |

Razonable para sitios con múltiples idiomas + imágenes.

---

## Stats finales

- **Builds OK:** 2/2
- **TypeCheck OK:** 2/2 (0 errors, 0 warnings)
- **Smoke tests:** 32/32 (100 %)
- **Validaciones contenido:** 10/11 PASS, 1 contextual (FTTH en /py/)
- **SRI presente:** sí
- **Hreflang AR:** 5 alternates
- **Blog duplicates:** 0
- **Total dist:** 43 MB

## Fallas

1. **FTTH en `/py/`** — 3 menciones contextuales (telco B2B + form selector + i18n dict). No constituyen oferta residencial; ver §5 nota.

Sin otras fallas.
