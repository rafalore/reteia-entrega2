# docs/api — Referencia OpenAPI del panel

> ⚠️ **CONTENIDO GENERADO** — No editar `openapi.json` a mano.

## Qué es esto

`openapi.json` es una spec **OpenAPI 3.0 básica** generada automáticamente con:

```bash
bun scripts/generate-openapi.ts
```

El script recorre `src/index.ts` línea por línea (streaming, sin cargarlo entero
en memoria) con regex controlados sobre los registros `app.get/post/put/delete/patch`,
sigue los mounts `app.route('/prefijo', factory)` y escanea el módulo del factory.
Por cada ruta genera el `path`, el método HTTP y un `summary` placeholder
(`GET /admin/drafts`, etc.) — **los summaries no describen el comportamiento real**.

## Limitaciones conocidas

- No incluye payloads de request/response ni esquemas (`components`).
- No extrae descripciones de comentarios.
- Routers anidados dentro de factories de factories pueden quedar fuera.

## Versión enriquecida

Para una spec con descripciones extraídas del código y las herramientas MCP
incluidas, usá el generador completo (sobreescribe este mismo `openapi.json`):

```bash
bun run scripts/generate-api-docs.ts
```

## Uso de la spec

Podés visualizarla copiando el JSON en <https://editor.swagger.io> o sirviéndola
con cualquier viewer OpenAPI 3.0. La ruta canónica dentro del panel es
`/admin/api/*` (ver `docs/guides/API_REFERENCE.md`).

## Errores en rutas nuevas: `application/problem+json` (RFC 9457)

Las rutas nuevas responden errores con `problem()` de `src/problem.ts` (contrato compartido con Veneia
`cw:contract:problem:1.0.0`, copia en `contracts/problem.v1.schema.json`). Las rutas existentes siguen con
`{ "error": "..." }`; por compatibilidad el cuerpo nuevo también trae `error` (= `detail`).

```json
{ "type": "urn:cw:error:not_found", "title": "Not Found", "status": 404,
  "detail": "No encontrado", "error": "No encontrado", "code": "not_found", "instance": "/x/7" }
```

- `code`: código estable en snake_case (`^[a-z][a-z0-9_]{1,63}$`).
- `detail` pasa por el enmascarado del logger: nunca lleva secretos ni trazas.
- Fuente en código: el esquema zod `ProblemSchema` de `src/problem-schema.ts` (validación en runtime con `ProblemSchema.safeParse`); `src/problem-schema.test.ts` verifica que `z.toJSONSchema(ProblemSchema)` coincide con el contrato canónico.
- Tests: `src/problem.test.ts`.
