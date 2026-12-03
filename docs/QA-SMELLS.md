# QA — Code Smells & candidatos a refactor

Auditoría sobre `comway-FINAL/src/` y `smartideas-FINAL/src/`. **No se refactoriza acá**, solo se inventaria con prioridad.

---

## 1. Inline styles repetidos (smell: candidatos a class CSS)

Top patrones repetidos `style="..."` con ≥50 chars (comway+smartideas):

| Repeticiones | Patrón | Recomendación |
|---|---|---|
| 7 | `background: linear-gradient(180deg, #001F3F 0%, #00081A 100%);` | Crear `.cw-bg-section-deep` en globals |
| 5 | `background: linear-gradient(180deg, #00081A 0%, #001F3F 100%);` | Crear `.cw-bg-section-deep-rev` |
| 5 | `background: linear-gradient(180deg, #00081A 0%, #001025 100%);` | Crear `.cw-bg-section-darker` |
| 3 | `border: 1px solid rgba(0,255,255,0.3); color: var(--color-accent-cyan);` | Ya existe `.cw-chip` con misma intención — consolidar |
| 3 | `background: rgba(0,8,26,0.7); border: 1px solid rgba(0,255,255,0.35); backdrop-filter: blur(6px);` | Crear `.cw-glass-cyan` |
| 3 | `background: rgba(0,255,255,0.10); border: 1px solid rgba(0,255,255,0.30); color: var(--color-accent-cyan);` | Crear `.cw-pill-cyan` |
| 3 | `background: linear-gradient(135deg, rgba(30,144,255,0.18), rgba(0,255,255,0.10)); border: 1px solid rgba(0,255,255,0.30);` | Crear `.cw-card-cyan-subtle` |
| 3 | `background: linear-gradient(135deg, #00081A 0%, #001F3F 60%, #00152B 100%);` | Crear `.cw-bg-hero-cyan` |
| 3 | `color: var(--color-text-muted); text-wrap: pretty;` (smartideas) | Agregar `text-wrap: pretty` global a `.cw-text-muted` |
| 2 | `border-color: rgba(0,255,255,0.20); aspect-ratio: 16/9; object-fit: cover;` | Crear `.cw-img-card` |

**Esfuerzo estimado:** 1-2 horas. Prioridad **media** (no rompe nada, mejora mantenibilidad).

## 2. Componentes >500 líneas (candidatos a split)

### Comway
| Archivo | Líneas | Diagnóstico |
|---|---|---|
| `TelcoServices.astro` | 1132 | Datos + presentación + script. Extraer `data/telco-services.ts`. |
| `IaPage.astro` | 839 | Idem. Extraer `data/ia-cases.ts`. |
| `CaseStudies.astro` | 757 | 12 casos hardcoded en el componente. Mover a `data/case-studies.ts` (los `I18nString` ya facilitan la extracción). |
| `BusinessServices.astro` | 640 | Mismo patrón. Extraer servicios. |
| `QuoteCalculator.astro` | 639 | Lógica de cálculo en `<script>`. Mover a `scripts/quote-calc.ts` y cargarlo con `<script src>`. |
| `BajaForm.astro` | 577 | Form + validación + Turnstile. Extraer validación a `lib/form-validation.ts` (compartible con ContactForm). |
| `HomeServices.astro` | 558 | Idem BusinessServices. |
| `Header.astro` | 507 | Aceptable: nav compleja + i18n + dropdowns + mobile. **Dejar como está**. |

### Smartideas
| Archivo | Líneas | Diagnóstico |
|---|---|---|
| `pages/index.astro` | **1652** | Anti-patrón. Toda la home en una sola página. Splitear en componentes (`HeroSI`, `ServiciosSI`, `AiDomoticaSI`, `CtaSI`, etc.). **Prioridad alta** si el cliente pide más cambios sobre smartideas. |

## 3. Funciones helper duplicadas entre componentes

Detectado por `grep "function pick\|function statLabel"`:

- `pick<K>(o)` aparece **idéntico** en `IaPage.astro:235`, `BusinessServices.astro:264`, `HomeServices.astro:242`. `TelcoServices.astro:37` lo tiene casi igual con tipo `ML`.
- `statLabel(s)` aparece duplicado en `HomeServices.astro:88` y `BusinessServices.astro:80`.
- `tp = useCountryTranslatedPath(country, lang)` se llama en 10+ componentes (esto es OK, viene de `i18n/utils.ts`).

**Recomendación:** mover `pick` y `pickArr` a `src/i18n/utils.ts` como `pickI18n<K>(o, lang)` y `pickI18nArr`. `statLabel` se vuelve un caso particular del mismo helper.

**Esfuerzo:** 30 min. Prioridad **alta** (3-4 archivos cambian, bajo riesgo, alto retorno de claridad).

## 4. Magic numbers / hardcoded strings (candidatos a config central)

### WhatsApp `5493876050860`
- 25 ocurrencias en 16 archivos.
- **YA está centralizado** en `src/i18n/companies.ts` (`COMPANIES.ar.whatsapp`).
- Pero hay 16 archivos que lo hardcodean igual en lugar de leerlo de `COMPANIES`.
- **Recomendación:** reemplazar literales por `COMPANIES[country].whatsapp`. Pasar lint regla `no-magic-strings` para `5493876050860`.

### Email `info@comway.com.ar` / `info@comway.com.py`
- Centralizado en `companies.ts` también.
- Hardcoded en `i18n/ui.ts` (4 idiomas × 2 países = 8 ocurrencias) y en `PortalLayout.astro`. En `ui.ts` es parcialmente justificable (texto traducido con emoji), pero conviene generar esos strings desde `COMPANIES` en lugar de duplicar.
- En `content/legal-*/*.md` también hardcoded — esto **no se puede evitar** (markdown estático, está bien).

### Turnstile sitekey `0x4AAAAAABxiX_oeSzZK0pdi`
- 3 ocurrencias: `BajaForm.astro`, `comway/ContactForm.astro`, `smartideas/ContactForm.astro`.
- Es **público** (no es secret), pero conviene moverlo a `src/config/turnstile.ts` exportando una constante. Si rota, un solo edit en lugar de tres.

### Texto WhatsApp hardcoded en ES
- `MobileStickyCta.astro:22` — `'Hola Comway, vi su sitio y quiero más info.'` **NO está i18n-zado**. Bug menor: en EN/PT/ZH el mensaje sigue saliendo en español.

## 5. i18n en componentes nuevos (B/D)

Verificación pedida sobre `QuoteCalculator`, `MobileStickyCta`, `TrustStrip`, `GuaranteeSection`, `CaseStudies`:

| Componente | Estado i18n |
|---|---|
| `QuoteCalculator.astro` | OK — todo via `t('calc.*')` y `labels` define-vars al script. |
| `MobileStickyCta.astro` | **PARCIAL** — labels OK, pero `waMsg` está hardcoded en español (línea 22). Agregar `t('mcta.wa.message')` a `ui.ts` en 4 idiomas. |
| `TrustStrip.astro` | OK — `t('trust.*')` para todos los labels. |
| `GuaranteeSection.astro` | OK — `t('guar.*')` para titles/bodies/CTA. |
| `CaseStudies.astro` | OK — usa tipo `I18nString` con 4 idiomas en cada caso. |

## 6. Drift entre comway y smartideas

`ContactForm.astro` existe en ambos repos.
- Mismo Turnstile sitekey (intencional según comentario: "válido para ambos dominios").
- Comway: tipado i18n (`useTranslations`), Tailwind con tokens `cw-*`.
- Smartideas: **sin i18n** (form 100% en ES, lógico porque smartideas es solo AR), agrega `DESTINATION_EMAIL = 'info@smartideas.com.ar'`, paleta diferente (`primary-*` `secondary-*` Tailwind, no tokens cyan).

**Diferencia legítima.** No conviene unificar — son brands distintas. **Sí conviene** documentar este drift en cabecera de cada archivo (smartideas ya lo hace en líneas 2-13). Comway debería agregar comentario "this form is comway-branded only; smartideas has its own copy under smartideas-FINAL/...".

---

## Top 5 smells priorizados (recomendación concreta)

1. **[ALTA] WhatsApp number hardcoded en 16 archivos** — ya hay `COMPANIES` en `i18n/companies.ts`, sólo falta reemplazar literales por la constante. 1 hora, riesgo bajo, evita inconsistencia futura cuando el número cambie.
2. **[ALTA] `pick()` duplicado en 4 componentes grandes** — mover a `i18n/utils.ts`. 30 min.
3. **[ALTA] `MobileStickyCta` mensaje WA en ES hardcoded** — bug real para EN/PT/ZH. Agregar key `mcta.wa.message` y usar `t()`. 10 min.
4. **[MEDIA] `pages/index.astro` de smartideas tiene 1652 líneas** — splitear en componentes. 2-3 horas. Solo si se prevén más cambios en smartideas.
5. **[MEDIA] Turnstile sitekey en 3 archivos** — mover a `config/turnstile.ts`. 5 min.

## Decisiones que necesita el cliente

- ¿Mover **WhatsApp/email/teléfono** definitivamente a `i18n/companies.ts` y prohibir literales? **(sí/no)** — recomendado **sí**.
- ¿**SchemaSuite Reviews**: querés que sacrifiquemos el bloque hasta tener 3 reseñas firmadas, o las dejamos con `[TODO real]` visible? — recomendado **sacar** (Google penaliza reseñas sintéticas).
- Coordenadas reales del local **AR Grand Bourg** y **PY Asunción** + códigos postales reales — **datos del cliente, no se pueden inventar**.
- ¿Teléfono PY local cuando esté disponible? Mientras tanto, ¿OK reusar `+54 9 387 605 0860` (situación actual) o dejarlo vacío? — recomendado **dejar AR como fallback explícito** y cambiar cuando llegue.
- ¿Esfuerzo de splitear `smartideas/pages/index.astro` (1652 líneas)? **(sí/no)** — recomendado **sí solo si hay más iteraciones planeadas**, si no es WORM es aceptable.
