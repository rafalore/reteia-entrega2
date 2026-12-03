---
title: Seguridad Y Buenas Prácticas
description: Gestión de usuarios en el panel
audience: public
tags: [security, seguridad, buenas, practicas]
last_verified: 2026-10-21
status: verified
---
> [!WARNING]
> La seguridad del panel es responsabilidad compartida. Aplicá estas prácticas desde el primer día y revisalas periódicamente.

# 🔐 Seguridad y buenas prácticas

![Gestión de usuarios en el panel](/admin/help-screenshots/users.png)

## 1. Acceso al panel

- **Usá HTTPS en producción.** Nunca enviés contraseñas ni 2FA por HTTP.
- **Deshabilitá el registro público.** El panel no tiene registro abierto; los usuarios se crean desde `/admin/users`.
- **Forzá 2FA (TOTP) para todos los administradores.** Cada usuario debe configurar su autenticador al primer ingreso.
- **No compartas cuentas.** Cada persona del equipo debe tener su propio usuario.

---

## 2. Roles y permisos

1. Andá a `/admin/roles`.
2. Creá roles acotados (por ejemplo, `Editor de contenido`, `Community manager`).
3. Asigná solo los permisos que necesitan.
4. En `/admin/users`, asigná los roles correspondientes.

> [!TIP]
> Seguí el principio de **mínimo privilegio**: si alguien solo publica en redes, no le des permiso para borrar usuarios.

---

## 3. Credenciales y API keys

- Guardá las API keys en la base de datos del panel o en variables de entorno, **nunca en el repositorio**.
- Rotá las keys cada 90 días o ante sospecha de fuga.
- Si usás `.env`, asegurate de que esté en `.gitignore`.
- No enviés credenciales por email, chat ni capturas de pantalla.

---

## 4. Auditoría

- Revisá `/admin/audit-logs` al menos una vez por semana.
- Prestad atención a:
  - Intentos de login fallidos repetidos.
  - Cambios de roles o permisos.
  - Deploys o publicaciones no esperadas.

---

## 5. Base de datos y backups

- La base de datos está en `database/panel.db`.
- Configurá backups automáticos en `/admin/backups` (SFTP o S3).
- Protegé los archivos de backup con los mismos cuidados que la base de datos original.
- No subas `panel.db` ni backups a repositorios públicos.

---

## 6. Seguridad de redes sociales

- Cada red requiere su propia app de desarrollador. No reutilicés apps personales para la empresa.
- Limitá los scopes de OAuth a lo estrictamente necesario.
- Revisá y renová los tokens OAuth antes de que venzan.
- Si desconectás una cuenta, borrá también el token desde el panel en `/admin/community`.

---

## 7. Deploy seguro

- Hacé build antes de deploy y revisá los logs.
- Usá SSH keys para la transferencia; evitá contraseñas en `DEPLOY_TARGETS`.
- Verificá que el sitio público responda con HTTP 200 después del deploy.
- No deployes directamente desde una rama en desarrollo.

---

## 8. Headers y protecciones

El panel incluye protecciones por defecto:

- Rate limiting por IP en `/admin/*`.
- CSRF token en formularios.
- Nonce en scripts inline.
- Security headers (CSP, HSTS, X-Frame-Options, etc.).

No deshabilites estas protecciones sin una razón validada.

---

## 9. Recomendaciones de infraestructura

- Mantené el servidor actualizado (`sudo apt update && sudo apt upgrade`).
- Restringí el acceso al puerto del panel (por ejemplo, con `ufw`).
- Considerá poner el panel detrás de un reverse proxy (Nginx/Caddy) con certificado SSL.
- Monitoreá el espacio en disco y los procesos.

---

## 10. ¿Sospechás una intrusión?

1. Cambiá la contraseña del usuario afectado y reiniciá su 2FA.
2. Revisá `/admin/audit-logs`.
3. Rotá las API keys de proveedores y redes sociales.
4. Hacé un backup de la base de datos y compará con una versión anterior.
5. Contactá al equipo de seguridad o al administrador de tu instancia.

---

> [!INFO]
> Documentación adicional:
> - [OWASP Top 10](https://owasp.org/www-project-top-ten/)
> - [Mozilla Web Security](https://infosec.mozilla.org/guidelines/web_security)
