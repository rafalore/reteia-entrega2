---
title: Verificación De Dominios En Buscadores
description: Guía para verificar la propiedad de un dominio ante Google Search Console y Bing Webmaster Tools desde el panel de Reteia.
audience: user
tags: [guides, search, verification, verificacion, dominios, buscadores]
last_verified: 2026-11-12
status: draft
---
# Verificación de dominios en buscadores

Guía para verificar la propiedad de un dominio ante **Google Search Console** y **Bing Webmaster Tools** desde el panel de Reteia.

> [!TIP]
> Tené a mano acceso al DNS o al código del sitio: la verificación suele consistir en agregar un registro o un archivo que el panel te indica.

## Requisitos

- Tener acceso de administrador al panel (`/admin`).
- Poder editar la zona DNS del dominio **o** subir archivos a la raíz del sitio.
- Tener una cuenta activa en [Google Search Console](https://search.google.com/search-console) o [Bing Webmaster Tools](https://www.bing.com/webmasters).

## Pasos rápidos

1. Ir a **Configurar → Asistentes guiados** → **Verificar dominio en buscadores** (`/admin/wizard/search-verification`).
2. Elegir el buscador (Google o Bing) y escribir el dominio raíz, por ejemplo `reteia.com`.
3. Elegir el método de verificación:
   - **DNS TXT** (recomendado): se genera un valor único que se publica como registro TXT.
   - **Archivo HTML**: se genera un archivo con un meta tag que se sube a la raíz del sitio.
4. Guardar el asistente para crear el registro local en Reteia.
5. Publicar la verificación en el dominio.
6. Entrar a la consola del buscador y confirmar la propiedad.
7. Volver al panel (`/admin/search-verification`) y marcar el dominio como verificado.

## Método DNS TXT

Es el más estable porque no depende de archivos en el servidor web.

1. En el asistente copiar el valor del registro TXT.
2. En la administración DNS del dominio crear un registro:
   - **Tipo**: `TXT`
   - **Host/Name**: `@` (raíz del dominio)
   - **Valor**: el token mostrado en el panel
3. Esperar la propagación DNS (puede tardar minutos u horas).
4. En Google/Bing iniciar la verificación por DNS.
5. En Reteia hacer clic en **Verificar DNS** o marcar manualmente como verificado.

### Ejemplo

```text
Tipo:  TXT
Host:  @
Valor: reteia-verify-abc123...
```

## Método HTML

Útil cuando no se tiene acceso a la zona DNS.

1. En el asistente elegir **Archivo HTML**.
2. El panel indica el nombre recomendado:
   - Google: cualquier nombre, por ejemplo `google.html`
   - Bing: `BingSiteAuth.xml`
3. Descargar o copiar el contenido del archivo generado.
4. Subir el archivo a la raíz del sitio, por ejemplo `https://reteia.com/google.html`.
5. Verificar que se abre correctamente en una pestaña de navegación privada.
6. En Google/Bing iniciar la verificación por archivo HTML.
7. En Reteia hacer clic en **Verificar HTML** o marcar manualmente como verificado.

## Administrar verificaciones

La pantalla `/admin/search-verification` muestra todas las verificaciones registradas:

- Dominio, proveedor y método.
- Estado (`pending`, `verified`, `failed`).
- Token de verificación.
- Acciones: ver detalle, ejecutar helper DNS/HTML, eliminar.

El botón **Marcar como verificado** actualiza el estado local después de que la consola del buscador confirme la propiedad.

## Limitaciones actuales

- El panel **no realiza llamadas OAuth** ni envía datos directamente a Google o Bing.
- Los helpers DNS y HTML son esqueletos: indican el valor esperado y las instrucciones, pero la confirmación final se hace desde la consola del buscador.
- La verificación automática por API queda pendiente hasta contar con credenciales de servicio y permisos de API correspondientes.

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| El token no coincide | Se copió con espacios o saltos de línea | Copiar el valor exacto desde el panel |
| DNS no se propaga | TTL alto o caché de resolutores | Esperar el TTL o usar `dig TXT ejemplo.com` |
| El archivo HTML no se ve | Ruta incorrecta o redirección HTTPS | Verificar la URL exacta en navegador privado |
| Bing rechaza el archivo | Nombre distinto a `BingSiteAuth.xml` | Renombrar el archivo exactamente |

## Enlaces oficiales

- [Google Search Console: métodos de verificación](https://support.google.com/webmasters/answer/9008080)
- [Bing Webmaster Tools: agregar y verificar sitio](https://www.bing.com/webmasters/help/add-and-verify-site-12a7a194)
