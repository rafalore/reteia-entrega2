---
title: Seguridad Y Buenas Prácticas
description: Gestión de usuarios en el panel
audience: user
tags: [guides, security, seguridad, buenas, practicas]
last_verified: 2026-11-12
status: draft
---
> [!WARNING]
> La seguridad del panel es responsabilidad compartida entre la plataforma y el equipo que lo opera. Aplicá estas prácticas desde el primer día y revisalas periódicamente.

# 🔐 Seguridad y Buenas Prácticas

![Gestión de usuarios en el panel](/admin/help-screenshots/users.png)

## 1. Acceso al panel

- **Usá HTTPS en producción.** Nunca enviés contraseñas ni códigos 2FA por HTTP.
- **Deshabilitá el registro público.** El panel no tiene registro abierto; los usuarios se crean desde `/admin/users`.
- **Forzá 2FA (TOTP) para todos los administradores.** Cada usuario debe configurar su autenticador al primer ingreso.
- **No compartas cuentas.** Cada persona del equipo debe tener su propio usuario.
- **Cerrá sesiones inactivas.** Las sesiones expiran después de **8 horas**; no uses extensiones de navegador para mantenerlas abiertas.

## 2. Autenticación de dos factores (2FA)

El panel usa **TOTP** (Time-based One-Time Password) compatible con Google Authenticator, Authy, Microsoft Authenticator y similares.

1. Al crear un usuario, el sistema marca el 2FA como pendiente (`PENDING_SETUP`).
2. En el primer login, el usuario escanea el QR y guarda el código de recuperación.
3. A partir de ese momento, cada login requiere usuario, contraseña **y** código TOTP.

> [!TIP]
> Si perdés el dispositivo 2FA, el reseteo lo tiene que hacer el equipo técnico con acceso al servidor (no hay botón en la pantalla de usuarios). Los detalles están en [Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md#-perdiste-el-2fa).

## 3. Política de contraseñas

El panel exige contraseñas con al menos:

- **12 caracteres**.
- Una **mayúscula**.
- Una **minúscula**.
- Un **número**.
- Un **símbolo**.
- No debe estar en la lista de contraseñas comunes.

Además:

- Las contraseñas se almacenan con **bcrypt (cost 12)**.
- Las contraseñas antiguas en SHA-256 se migran automáticamente al próximo login exitoso.
- Rotá contraseñas cada **90 días** o ante sospecha de fuga.

## 4. Sesiones

- La sesión es un **JWT firmado (HS256)** almacenado en una cookie `httpOnly` llamada `session`.
- Duración: **8 horas**.
- La cookie usa `SameSite=Strict` en producción y solo se transmite por HTTPS (`Secure`).
- Cerrar sesión (`/admin/logout`) elimina la cookie inmediatamente.

## 5. Roles y permisos (RBAC)

1. Andá a `/admin/roles`.
2. Creá roles acotados (por ejemplo, `Editor de contenido`, `Community manager`).
3. Asigná solo los permisos que necesitan.
4. En `/admin/users`, asigná los roles correspondientes.

Roles incluidos por defecto: `superadmin`, `admin`, `editor`, `viewer`, `developer`, `advocate`.

> [!TIP]
> Seguí el principio de **mínimo privilegio**: si alguien solo publica en redes, no le des permiso para borrar usuarios.

## 6. Protección CSRF

El panel protege todas las acciones que modifican datos (POST, PUT, PATCH, DELETE) con un **token CSRF vinculado a la sesión**.

- El token se envía como cookie `csrf_token` y debe repetirse en el header `x-csrf-token` o en el campo `_csrf` del formulario.
- Las peticiones sin token o con token incorrecto reciben **403**.
- No deshabilites esta protección; si una vista legada falla, revisá que incluya el campo `_csrf`.

## 7. Rate limiting

El panel limita las peticiones por IP para prevenir abuso:

| Ruta | Límite | Ventana |
|---|---|---|
| `/admin/login` | 10 intentos | 1 minuto |
| `/admin/*` | 120 peticiones | 1 minuto |
| `/api/*` | 300 peticiones | 1 minuto |
| `/webhooks/*` | 60 peticiones | 1 minuto |

Además, después de **5 intentos de login fallidos** en 15 minutos desde la misma IP, el sistema bloquea el acceso por 15 minutos y envía una alerta de seguridad si Slack está configurado.

Las respuestas incluyen headers `X-RateLimit-Limit`, `X-RateLimit-Remaining` y `Retry-After` cuando se activa el límite.

## 8. Allowlist de IPs para administración

Podés restringir el acceso al panel a una lista de IPs o redes autorizadas mediante la variable de entorno `ADMIN_IP_ALLOWLIST`:

```bash
ADMIN_IP_ALLOWLIST=192.0.2.10,203.0.113.0/24
```

- Soporta IPs individuales y rangos CIDR IPv4.
- Si la variable está vacía, el acceso no se restringe por IP.
- Las IPs se detectan respetando proxies de confianza configurados en `TRUSTED_PROXIES`.

## 9. Credenciales y API keys

- Guardá las API keys en la base de datos del panel o en variables de entorno, **nunca en el repositorio**.
- El panel encripta en reposo las API keys y tokens sensibles usando **AES-256-GCM** con la clave `PANEL_ENCRYPTION_KEY`.
- Rotá las keys cada 90 días o ante sospecha de fuga.
- Si usás `.env`, asegurate de que esté en `.gitignore`.
- No enviés credenciales por email, chat ni capturas de pantalla.

## 10. Guardrails y seguridad de contenido con IA

El panel incluye guardrails para detectar contenido riesgoso en prompts y salidas de IA:

- **Escáner heurístico**: detecta inyección de prompts, jailbreaks, intentos de extracción de secretos, PII (tarjetas, DNI, emails) y caracteres Unicode sospechosos.
- **Modelos de guardia locales** (Ollama): `comway-guard` y `comway-guard-inject`.
- **Integraciones opcionales**: OpenAI Moderation, Perspective API, Azure Content Safety y un endpoint genérico.
- Configuración en **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`).
- El modo **fail-closed** está activo por defecto: si el escáner remoto falla, se bloquea la operación.

> [!TIP]
> Revisá los logs de guardrails en `/admin/audit-logs` con el recurso `guardrail`.

## 11. Auditoría

- Revisá `/admin/audit-logs` al menos una vez por semana.
- Se registran automáticamente:
  - Intentos de login fallidos y exitosos.
  - Cambios de roles y permisos.
  - Creación, edición y eliminación de usuarios.
  - Ejecuciones de guardrails y escáner de dependencias.
  - Deploys, publicaciones y cambios de configuración crítica.
- Prestad atención a:
  - Intentos de login fallidos repetidos.
  - Cambios de roles o permisos fuera de horario.
  - Deploys o publicaciones no esperadas.

## 12. Escáner de vulnerabilidades de dependencias

El panel incluye un escáner que revisa los paquetes de `package.json` contra advisories conocidos.

- Ejecutalo desde `/admin/security/scan` o con `bun run scripts/audit-dependencies.ts`.
- Usa `bun audit` por defecto y **OSV.dev** como respaldo.
- Los reportes se guardan en `database/security/dependency-audit.json`.
- Si encontrás vulnerabilidades **HIGH** o **CRITICAL**, el panel genera una notificación interna.

Más detalles en [`SECURITY_SCAN.md`](./SECURITY_SCAN.md).

## 13. Base de datos y backups

- La base de datos está en `database/panel.db`.
- Configurá backups automáticos en `/admin/backups` (SFTP o S3).
- **Las claves API y tokens sensibles están encriptados en la base de datos** con AES-256-GCM, por lo que los backups heredan esa protección.
- No subas `panel.db` ni backups sin cifrar a repositorios públicos.
- Para un mayor nivel de protección, activá el cifrado del lado del servidor en el destino del backup (S3 SSE, disco cifrado en el servidor SFTP) y restringí el acceso a los archivos de backup.

## 14. Headers y protecciones adicionales

El panel incluye protecciones por defecto:

- **Content Security Policy (CSP)** con nonces para scripts inline.
- **HSTS** en producción (`max-age=63072000; includeSubDomains; preload`).
- **X-Frame-Options: DENY**, **X-Content-Type-Options: nosniff**, **Referrer-Policy**, **Permissions-Policy**, **CORP**, **COOP**.
- **Anti-bot honeypot** en el login (`website`, oculto para humanos).
- **Límite de tamaño de payload**: 10 MB por defecto.
- **Prevención SSRF**: en producción se bloquean las direcciones privadas y localhost en URLs salientes.

No deshabilites estas protecciones sin una razón validada.

## 15. Seguridad de redes sociales

- Cada red requiere su propia app de desarrollador. No reutilicés apps personales para la empresa.
- Limitá los scopes de OAuth a lo estrictamente necesario.
- Revisá y renová los tokens OAuth antes de que venzan.
- Si desconectás una cuenta, borrá también el token desde el panel en `/admin/community`.

## 16. Deploy seguro

- Hacé build antes de deploy y revisá los logs.
- Usá SSH keys para la transferencia; evitá contraseñas en `DEPLOY_TARGETS`.
- Verificá que el sitio público responda con HTTP 200 después del deploy.
- No deployes directamente desde una rama en desarrollo.

## 17. Recomendaciones de infraestructura

- Mantené el servidor actualizado (`sudo apt update && sudo apt upgrade`).
- Restringí el acceso al puerto del panel (por ejemplo, con `ufw`).
- Considerá poner el panel detrás de un reverse proxy (Nginx/Caddy) con certificado SSL.
- Monitoreá el espacio en disco y los procesos.
- Configurá `TRUSTED_PROXIES` para que el panel detecte correctamente la IP del cliente detrás de Cloudflare o Nginx.
- Guardá `SESSION_SECRET` y `PANEL_ENCRYPTION_KEY` en variables de entorno seguras (no en el repo); ambas deben tener al menos 16 caracteres, idealmente 32 o más.

## 18. Licencia y seguridad de instancia

> [!IMPORTANT]
> El sistema de licencias fue **eliminado** del panel: no hay middleware de validación, ni servidor de licencias, ni pantalla `/admin/license`. Todas las funciones están siempre habilitadas. Si ves documentación o avisos de licencia, son de versiones anteriores.

## 19. ¿Sospechás una intrusión?

1. Cambiá la contraseña del usuario afectado y reiniciá su 2FA.
2. Revisá `/admin/audit-logs` y `/admin/security`.
3. Rotá las API keys de proveedores y redes sociales.
4. Hacé un backup de la base de datos y compará con una versión anterior.
5. Ejecutá el escáner de dependencias: `bun run scripts/audit-dependencies.ts`.
6. Verificá la allowlist de IPs y los roles de usuario.
7. Contactá al equipo de seguridad o al administrador de tu instancia.

---

> [!INFO]
> Documentación adicional:
> - [Escáner de dependencias](./SECURITY_SCAN.md)
> - [Manual de arquitectura de seguridad](../SECURITY_ARCHITECTURE.md)
> - [OWASP Top 10](https://owasp.org/www-project-top-ten/)
> - [Mozilla Web Security](https://infosec.mozilla.org/guidelines/web_security)
