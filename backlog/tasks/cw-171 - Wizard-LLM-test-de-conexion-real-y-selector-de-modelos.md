---
id: CW-171
title: 'Wizard LLM: test de conexión real (botón + paso test server-side) y selector de modelos'
status: Done
assignee: []
created_date: '2026-10-20 16:40'
labels: [wizard, llm, ollama, ux, seguridad]
milestone: m-0
dependencies: []
ordinal: 17100
---

# Contexto

Pedido de Rafael (2026-10-20): en "Test de conexión" del wizard LLM no
ejecutaba ningún test (era texto estático) y el modelo era tipeo libre
(regla CW-170). Además detectamos que la `api_key` de Ollama en
`llm_configs` estaba corrupta ("na): 2e0c85c9...", pegado mal al copiar) y
quedaba una copia en claro en `wizard_progress`.

# Cambio

1. **Endpoint `POST /admin/settings/test-llm`** (requireAuth, permiso
   `llm.edit`, POST y no GET para no dejar la key en logs): valida
   provider/endpoint/model y devuelve el resultado del test en JSON.
2. **Paso "Endpoint, modelo y parámetros"**: campo `api_key` movido acá (el
   paso apikey quedó solo con links + nota), botón "Probar conexión y
   cargar modelos" que hace POST a `/admin/settings/test-llm` (muestra
   info-box success/warning) y `GET /admin/settings/models` para llenar un
   `<select>` que al elegir pisa el input model (CW-170: sin tipeo libre).
3. **Paso "Test de conexión"**: ejecuta `testLlmConfig` server-side con los
   datos de `wizard_progress` al renderizar (sin guardar nada) y muestra el
   resultado real (OK con modelo y respuesta, o error concreto, o skipped
   si faltan datos). `WizardStepContext` ganó campo opcional
   `llmTestResult`.
4. **Redacción de la key**: en el POST finish del wizard, `applyWizardSave`
   corre primero (necesita la key completa para persistirla encriptada en
   `llm_configs`) y después se redacta `api_key` de `wizard_progress` antes
   de `saveWizardProgress`. No queda copia en claro.
5. **Key Ollama corregida** en `llm_configs` (id=186): reemplazada la key
   corrupta por la real; verificado `GET /api/tags` → 200. Eliminada la
   api_key en claro de `wizard_progress` con `json_remove`.

# Verificación

- `src/wizard-llm-probe.test.ts` (nuevo, 6 tests): render del paso endpoint
  (botón/endpoints/api_key), render del paso test OK y error, POST test-llm
  sin model → 400, paso test ejecuta el test real contra
  `http://127.0.0.1:1` y muestra "Error de conexión", finish redacta la key
  de wizard_progress.
- `bun test src/wizard-llm-probe.test.ts src/test-state.test.ts` → 18 pass.
- `bun test src/wizards.test.ts src/apply-wizard-save-sync.test.ts` → pass.
- `bun test src/security-smoke.test.ts src/security-hardening.test.ts` → 22
  pass (el endpoint nuevo no afectó CSP/headers).
- Drift corregido en `test-state.test.ts` (total real 242) y
  `scripts/test-sectors.ts`: registrados `wizard-llm-probe`,
  `apply-wizard-save-sync`, `wizard-render-data`, `csrf-legacy-session` en
  sector core (antes caían en misc / conteo desactualizado).
- `bun build src/index.ts --target=bun` → exit 0.
- Servicio reiniciado (systemd user `comway-panel.service`), activo,
  `/admin/login` → 200.
- Ollama `http://192.168.200.2:11435/api/tags` con key corregida → 200.

# Nota para tests futuros

Los tests HTTP que usan `createUser` deben setear un `totp_secret` real (ej.
base32 `JBSWY3DPEHPK3PXP`, patrón de `jobs-routes.test.ts`/`tenants.test.ts`)
antes de `createSession`; si no, requireAuth redirige a `/admin/setup-2fa`
(302) aunque la sesión sea válida.
