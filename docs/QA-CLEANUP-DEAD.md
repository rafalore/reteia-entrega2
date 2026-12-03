# QA — Cleanup de código muerto

Fecha: 2026-05-05
Branch: working dir `/home/claude/comway-FINAL/`
Stack: Astro 6 + TypeScript estricto.

## Estado final

- `bun run build` -> OK (146 páginas, ~4.4s)
- `bunx astro check` -> 0 errors, 0 warnings, 30 hints (antes: 8 warnings ts(6133))

## Archivos modificados

### 1. `src/components/Header.astro` (-29 líneas, 507 -> 478)

Removido:

- **Bloque `initCountryDropdown`** completo (script handler para
  `[data-country-dropdown]` / `[data-country-trigger]` / `[data-country-menu]`).
  Verificado que esos selectors NO existen en el HTML del template — el country
  switcher fue removido previamente y el script quedó huérfano (~20 líneas).
- Llamada a `initCountryDropdown()` dentro de `init()`.
- Frontmatter: `const otherCountry`, `const otherCountryUrl`, `const currentFlag`
  (declarados nunca usados — warnings ts(6133)).
- Parámetro no usado `ev` en handler de `[data-lang-chips] a` (warning ts(6133)).

### 2. `src/components/CasesSection.astro` (-2 líneas)

- Removido `const lang = getLangFromUrl(...)` (no referenciado).
- Removido `getLangFromUrl` del import (ya sin consumidores).

### 3. `src/components/GuaranteeSection.astro` (-1 línea)

- Removido `const tp = useCountryTranslatedPath(...)` (no referenciado).
- Removido `useCountryTranslatedPath` del import.

### 4. `src/components/HomeServices.astro` (-1 línea)

- Removido `const t = useTranslations(lang)` (no referenciado;
  los `t` internos en línea 537 son locales del script de animación).
- Removido `useTranslations` del import.

### 5. `src/components/IaPage.astro` (-1 línea)

- Removido `const t = useTranslations(lang)` (no referenciado;
  `a.t` en template usa la propiedad del objeto, no la const).
- Removido `useTranslations` del import.

### 6. `src/components/QuoteCalculator.astro` (-1 línea)

- Removido `const nodes = nodesOptions[nodesIdx]` en línea 546
  (warning ts(6133); línea 579 redeclara `nodes` en su propio scope).

## Tareas verificadas — sin cambios necesarios

- **console.log/warn/debug**: `grep -rn "console\.(log|warn|debug)" src/`
  -> sin coincidencias. No hay debug residual.
- **HTML comments redundantes**: `grep` con patrones
  `TODO eliminar|debug|deprecated|removed|wip` -> sin coincidencias.
  Todos los comentarios HTML son doc legítimo o anclas semánticas.

## Candidatos a revisar manualmente (NO tocados)

- `src/components/Header.astro:418-432` — handler `[data-lang-chips] a`
  guarda `cw-lang` en localStorage pero no se observó código que lo lea.
  Podría ser código muerto, pero requiere revisar `astro:page-load` global y
  posibles usos en otros componentes/layouts antes de eliminar.
- 30 "hints" reportados por `astro check` — no son warnings; ignorables salvo
  pulido futuro.

## Verificación

```bash
bunx astro check    # 0 errors, 0 warnings
bun run build       # 146 page(s) built in 4.42s
```

Total: 6 archivos, ~35 líneas removidas. Cero impacto en la salida HTML.
