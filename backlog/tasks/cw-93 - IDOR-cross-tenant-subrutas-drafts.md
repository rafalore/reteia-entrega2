---
id: CW-93
title: 'Seguridad: IDOR cross-tenant en sub-rutas de drafts (email/wordpress/plagiarism/locks/improve)'
status: Done
assignee: []
created_date: '2026-10-12 14:30'
labels: [seguridad, red-team]
milestone: m-0
dependencies: []
ordinal: 9300
---

# Contexto

Finding CONFIRMED por CT 1013 (red-team engagement 2026-10-12, instancia
desechable :4330): `GET /admin/api/drafts/:id/email/preview` cargaba el
draft con `getDraftById(draftId)` sin filtrar por tenant, devolviendo 200
con el contenido real de drafts de otros tenants. Auditoria de hermanos
solicitada por 1013 encontro la misma familia de bug en: email/test,
email/schedule, wordpress/publish, plagiarism (panel/:draftId, /:draftId,
/api/:draftId), los 4 endpoints de edit locks (get/post/refresh/delete) y
improve.

# Cambio

- `panel/src/email-routes.ts`: `registerEmailRoutes` recibe `tenantScope`
  (4to parametro) y lo aplica en preview/test/schedule.
- `panel/src/wordpress-routes.ts`: mismo patron en publish.
- `panel/src/plagiarism-routes.ts`: guards de pertenencia (404 si el draft
  no es del tenant) en panel/:draftId, check, detail y api/:draftId.
- `panel/src/feature-routes.ts`: guards en los 4 endpoints de locks
  (GET/POST/DELETE/refresh). Import de `getDraftById` agregado.
- `panel/src/index.ts`: locks POST/refresh/DELETE + improve (:3316, que
  hacia un `SELECT * FROM drafts` crudo) ahora usan
  `getDraftById(id, tenantScope(c))`. Los 4 registros de rutas pasan
  `tenantScope` como 4to argumento.

Patron del fix: lookup por id siempre con `tenantScope(c)`; objeto
extranjero indistinguible de inexistente (404 generico, sin filtrado por
excepcion). El owner (tenant NULL) sigue viendo todo.

# Verificacion

- Repro previo al fix: JWT tenant-a → `GET /admin/api/drafts/2/email/preview`
  devolvia 200 con contenido de tenant-b.
- `panel/src/drafts-tenant-scope.test.ts` (nuevo, 9 tests): 404 sobre draft
  extranjero en todas las superficies + 200 sobre draft propio + owner
  ve ambos tenants. 9/9 pass con DB fresca.
- Suite completa: ver resultado del run 2026-10-12.
- Instancia desechable :4330 redeployed con el fix; re-verificacion en vivo
  pendiente de confirmacion por CT 1013 (loop red-team).
