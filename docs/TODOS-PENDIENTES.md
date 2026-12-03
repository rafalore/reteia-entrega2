# TODOs pendientes — comway + smartideas

Inventario de marcadores `TODO / FIXME / XXX / HACK` encontrados en `src/` de ambos repos. Categorizados por impacto sobre la salida en producción.

Comando reproducible:
```
grep -rn "TODO\|FIXME\|XXX\|HACK" /home/claude/comway-FINAL/src/ /home/claude/smartideas-FINAL/src/
```

---

## A. Bloqueantes para SEO local / datos en producción

Estos TODOs ya están en el HTML servido (Schema.org `LocalBusiness` y `Review`). Si quedan así pueden:
- generar warnings en Google Rich Results Test,
- mostrar coordenadas equivocadas en Maps,
- exponer literalmente `[TODO real]` como nombre de autor de testimonio.

| Archivo | Línea | TODO | Impacto |
|---|---|---|---|
| `comway/src/components/seo/SchemaSuite.astro` | 64 | Confirmar **CP exacto** del local Bº Grand Bourg (hoy `4400` genérico) | Medio — Postal code en `LocalBusiness` |
| `comway/src/components/seo/SchemaSuite.astro` | 69 | Confirmar **lat/long reales del local AR** (hoy `-24.7821` ≈ Salta capital, no W del barrio) | Alto — Maps puede dropear el pin |
| `comway/src/components/seo/SchemaSuite.astro` | 109 | Definir **número telefónico PY local** | Medio — hoy reusa el AR |
| `comway/src/components/seo/SchemaSuite.astro` | 121 | Confirmar **postalCode PY** | Medio |
| `comway/src/components/seo/SchemaSuite.astro` | 125 | Confirmar **lat/long reales del local PY** | Alto |
| `comway/src/components/seo/SchemaSuite.astro` | 421-438 | Tres `Review` con `author: 'Cliente B2B Salta [TODO real]'`, `'Integrador NOA [TODO real]'`, `'Industria regional [TODO real]'` | **Crítico** — Google penaliza reseñas falsas/sintéticas y el string `[TODO real]` se sirve al cliente. |

Decisión necesaria del cliente:
- ¿Tenemos las **coordenadas exactas** de ambos locales (AR Grand Bourg + PY Asunción)?
- ¿Tenemos **3 testimonios firmados con consentimiento** o conviene **sacar el bloque `Review`** del Schema hasta tenerlos?

## B. No bloqueantes — operativos / mantenimiento

| Archivo | Línea | TODO | Acción |
|---|---|---|---|
| `comway/src/components/BajaForm.astro` | 326 | "Regenerar SRI hash mensualmente con `scripts/update-sri.sh` (Turnstile rota su bundle)" | Recordatorio operativo. Conviene scripteado en cron / CI mensual. |
| `comway/src/components/ContactForm.astro` | 127 | Idem SRI Turnstile | Idem |
| `smartideas/src/components/ContactForm.astro` | 163 | Idem SRI Turnstile | Idem |

## C. Falsos positivos (no son TODOs reales)

| Archivo | Línea | Nota |
|---|---|---|
| `comway/src/components/Header.astro` | 12 | "incluye TODOS los links" — la palabra "TODOS" en español es ruido del grep. |
| `comway/src/components/AnimatedBackground.astro` | 268 | "Reduced motion: TODO estático" — "TODO" como adjetivo español, no marker. |
| `smartideas/src/components/AnimatedBackground.astro` | 268 | Idem. |
| `comway/src/components/seo/SchemaSuite.astro` | 16, 44, 418 | Comentarios docstring que **describen** los TODO de abajo, no son nuevos. |

---

## Resumen ejecutivo

- 9 TODOs reales en `SchemaSuite.astro` — todos sobre datos del cliente (coords, CP, teléfono PY, reseñas reales).
- 3 TODOs operativos sobre **regeneración mensual de SRI hash de Turnstile** — automatizable.
- 0 TODOs en lógica de aplicación, formularios, i18n o portal. El código está limpio en ese sentido.
- Smartideas hereda solo el TODO de SRI; nada propio.

**Próxima acción sugerida:** pedirle al cliente las coordenadas reales y decidir Review (sacar o reemplazar). Eso desbloquea los 6 TODOs críticos de SEO local con un solo edit.
