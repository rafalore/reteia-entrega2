---
title: Solución De Problemas
description: Hub de solución de problemas por síntoma. Buscá tu categoría (Login, Licencia, Publicación, IA, Imágenes/Video, Redes, Deploy), seguí los pasos de diagnóstico y, si nada funciona, abrí un ticket en Soporte.
audience: user
tags: [guides, troubleshooting, solucion, problemas]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> Si algo no funciona, empezá por acá. Buscá la categoría de tu síntoma y seguí los pasos en orden: causa probable → diagnóstico → solución.

# 🛠️ Solución de Problemas

## 🔐 Login y acceso

### "Usuario o contraseña incorrectos"
- **Causa probable:** credenciales mal escritas o usuario deshabilitado.
- **Diagnóstico:** revisá mayúsculas/minúsculas y que no tengas el teclado en otro idioma. Probá de nuevo con calma.
- **Solución:** si seguís sin entrar, pedile a un administrador que resetee tu contraseña desde `/admin/users`.

> [!TIP]
> La guía completa de acceso y doble factor está en [/admin/docs/guides/LOGIN_AND_2FA.md](/admin/docs/guides/LOGIN_AND_2FA.md).

### "Código 2FA inválido"
- **Causa probable:** el código venció (duran 30 segundos) o la hora de tu celular está desfasada.
- **Diagnóstico:** esperá el código siguiente de la app y usalo apenas aparece.
- **Solución:** sincronizá la hora automática de tu celular (Ajustes → Fecha y hora → Automática).

### Perdí el acceso al 2FA (celular roto, app borrada)
- **Causa probable:** ya no tenés el dispositivo que generaba los códigos.
- **Solución:** no podés recuperarlo solo por seguridad. Contactá a un administrador: desde `/admin/users` puede resetear tu 2FA y vas a poder configurarlo de nuevo al ingresar.

---

## 💼 Licencia

> [!INFO]
> El sistema de licencias fue eliminado del panel. Todas las funciones están siempre habilitadas y no existe más la pantalla `/admin/license` ni el servidor de licencias. Si ves un aviso de licencia en una versión vieja, actualizá el panel desde `/admin/settings/updates`. Más detalle (histórico) en [/admin/docs/guides/LICENSE_MANAGEMENT.md](/admin/docs/guides/LICENSE_MANAGEMENT.md).

---

## 📣 Publicación

### Un post quedó en estado "error"
- **Causa probable:** token de la red social vencido, cuenta desconectada o contenido rechazado por la plataforma.
- **Diagnóstico:** andá a `/admin/publications` y leé el mensaje de error del post. Te dice la red y el motivo.
- **Solución:**
  1. Si es token vencido o cuenta desconectada: reconectá la cuenta desde `/admin/accounts`.
  2. Si la plataforma rechazó el contenido, corregilo y volvé a publicar.
  3. Si quedaron posts programados sin enviar, usá el botón **Publicar agendadas ahora** en `/admin/publications`.

### "Watchdog en cooldown" / publicaciones pausadas
- **Causa probable:** es **normal**: el sistema detectó rate limit o cuota excedida en una red y pausa temporalmente para proteger tu cuenta.
- **Diagnóstico:** abrí `/admin/notifications`: la notificación de cooldown explica el motivo y te lleva a `/admin/app-settings`.
- **Solución:** esperá el período de cooldown indicado. No fuerces publicaciones manuales durante ese tiempo.

> [!IMPORTANT]
> Los cooldowns existen para que las plataformas no te bloqueen la cuenta por exceso de publicaciones. Respetalos.

---

## 🤖 IA (texto / LLM)

### El LLM no responde o da error
- **Causa probable:** endpoint mal configurado, API key inválida o sin créditos.
- **Diagnóstico:** andá a `/admin/settings` y, en la configuración del LLM que usás, tocá el botón **Test**. Te muestra si la conexión funciona y el error exacto si falla.
- **Solución:**
  1. Verificá la URL del endpoint (completa, con `https://`).
  2. Verificá que la API key esté bien pegada, sin espacios de más.
  3. Confirmá que te queden créditos/saldo en el proveedor.
  4. Si el botón **Test** funciona pero algo sigue fallando, revisá que esa configuración esté **Activa** y marcada como **Default global** si querés que sea la principal.

> [!TIP]
> Si usás Ollama (modelos locales), el servicio tiene que estar corriendo en el servidor. Quien administre el servidor puede verificarlo con `systemctl status ollama`.

> [!TIP]
> El botón **Modelos** de cada configuración lista los modelos disponibles de tu proveedor: útil si no ves el que querés usar.

> [!TIP]
> Configuración avanzada en [/admin/docs/guides/LLM_SETUP.md](/admin/docs/guides/LLM_SETUP.md).

---

## 🖼️ Imágenes y video

### Falla la generación de imágenes
- **Causa probable:** configuración de imagen inactiva, API key sin créditos, o prompt con contenido no permitido.
- **Diagnóstico:** andá a `/admin/image-configs` y verificá que haya al menos una configuración **Activa**.
- **Solución:**
  1. Probá con otro proveedor (creá una configuración alternativa en `/admin/image-configs`).
  2. Usá las flechas **↑ / ↓** para subir de prioridad la configuración que funciona.
  3. Verificá API key y créditos del proveedor.
  4. Revisá que el prompt no describa contenido prohibido: los proveedores rechazan esos pedidos.

> [!TIP]
> Si las imágenes se generan pero no se ven, verificá el directorio de medios con el chequeo en `/admin/settings` (sección de medios) o pedile al administrador que lo haga.

### Falla la generación de video
- **Causa probable:** configuración de video inactiva o falta ffmpeg en el servidor.
- **Diagnóstico:** revisá `/admin/video-configs` (misma idea que las imágenes: proveedor, API key, activa).
- **Solución:** si el error menciona ffmpeg, el servidor necesita instalarlo. La guía paso a paso está en [/admin/docs/guides/FFMPEG_HELPER.md](/admin/docs/guides/FFMPEG_HELPER.md) y también en `/admin/docs/ffmpeg-helper` desde el panel.

---

## 🌐 Redes sociales

### No puedo publicar en LinkedIn
- **Causa probable:** faltan productos de API aprobados, URLs de redirección mal configuradas o token vencido.
- **Diagnóstico:** usá el diagnóstico integrado en `/admin/accounts/linkedin/diagnostics`: muestra las cuentas conectadas, los productos de la app, los errores recientes y un botón para probar cada cuenta.
- **Solución:**
  1. Confirmá que la app de LinkedIn tenga las URLs de redirección correctas y los productos agregados (en `/admin/linkedin/products` podés ver el estado).
  2. Si el token venció, reconectá la cuenta desde `/admin/accounts`.

### Una cuenta aparece desconectada o falla (cualquier red)
- **Causa probable:** la plataforma revocó el token o venció por inactividad.
- **Diagnóstico:** andá a `/admin/accounts` y tocá **Probar** en la cuenta: te confirma si la conexión sigue viva.
- **Solución:** si falla el test, reconectá la cuenta con el botón **Conectar** de esa red.

> [!TIP]
> El chequeo general de todas las redes está en `/admin/social/health`. Guías por red: [/admin/docs/guides/SOCIAL_ACCOUNTS.md](/admin/docs/guides/SOCIAL_ACCOUNTS.md).

---

## 🚀 Deploy

### El deploy de un sitio falla
- **Causa probable:** credenciales del servidor de destino vencidas, sitio mal configurado o destino caído.
- **Diagnóstico:** andá a `/admin/websites` y tocá **Probar conexión** en el sitio que falla: te dice si el panel llega al destino.
- **Solución:**
  1. Si la conexión falla, editá el sitio y verificá credenciales, ruta remota y método de deploy.
  2. Revisá `/admin/deploy` para ver el estado y volver a intentar la publicación.
  3. El estado de las publicaciones del sitio también aparece en `/admin/publications`.

> [!TIP]
> Guía completa de deploy en [/admin/docs/guides/DEPLOY.md](/admin/docs/guides/DEPLOY.md).

### El panel entero no responde (solo si administrás el servidor)
- **Diagnóstico y solución:** verificá y reiniciá los servicios del sistema:
  ```bash
  systemctl --user status comway-panel.service
  systemctl --user status comway-watchdog.service
  journalctl --user -u comway-panel.service -f
  systemctl --user restart comway-panel.service
  ```

---

## 🆘 ¿No encontraste tu problema?

- Revisá `/admin/notifications`: casi todos los errores del sistema dejan una notificación con el detalle.
- Buscá en la ayuda integrada: `/admin/help` (guías por funcionalidad) o `/admin/docs` (documentación completa).
- Si sos administrador o parte del equipo de operaciones, revisá los logs del servicio (`journalctl -u panel`) y el estado del sistema en `/admin/system`.
- Si sos usuario final, contactá al administrador de tu sistema y contale el síntoma, en qué pantalla pasó y el texto exacto del error (o una captura).

> [!WARNING]
> No compartas tu contraseña ni códigos 2FA en un ticket de soporte: nadie del equipo debería pedírtelos.
