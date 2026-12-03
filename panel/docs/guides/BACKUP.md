---
title: Copias de seguridad
description: Configurá destinos remotos SFTP o S3 para que el panel suba la base de datos sola cada 6 horas, con backup manual y prueba de conexión por destino.
audience: user
tags: [guides, backup, backups, copias de seguridad, sftp, s3]
last_verified: 2026-11-12
status: draft
---
# 💾 Copias de seguridad

El panel guarda una copia de su base de datos en un servidor remoto tuyo (SFTP o S3). Así, si algo falla, siempre tenés un respaldo reciente afuera de la máquina donde corre el panel.

## Qué hace

- **Backup automático cada 6 horas**: mientras el panel está corriendo, sube la base de datos a todos los destinos activos, sin que hagas nada.
- **Backup manual**: el botón **Backup ahora** sube la copia en el momento, por cada destino configurado.
- **Prueba de conexión**: el botón **Test** verifica que el destino responda sin subir ni borrar nada.
- **Historial por destino**: la tabla muestra el último backup exitoso y el último error de cada configuración.

## Qué NO hace (importante)

- **No genera un `.zip` descargable** desde la pantalla: la copia viaja directo a tu servidor remoto.
- **No restaura subiendo un archivo**: la restauración se hace fuera del panel (ver más abajo).
- **No hay opción "completo vs solo DB"**: la copia siempre es la base de datos del panel, que es donde vive la información del sistema.

## Requisitos previos

- Tu usuario necesita el permiso de gestión de copias de seguridad (lo tiene el rol **admin**).
- Para **SFTP**: el comando `sftp` instalado en el servidor donde corre el panel.
- Para **S3**: el comando `aws` instalado, o credenciales cargadas en la configuración del destino.

## Crear un destino de backup

1. Andá a **Configurar → Copias de seguridad** (`/admin/backups`).
2. En **Proveedor**, elegí **SFTP / SSH** o **AWS S3 compatible**.
3. Poné un **Nombre identificatorio** para reconocerlo (por ejemplo, el nombre del servidor o del bucket).
4. Completá los datos del proveedor:
   - **SFTP**: Host, Puerto (por defecto 22), Usuario, y Contraseña **o** Clave privada (el path del archivo de clave en el servidor), más la Ruta remota donde se guardan las copias.
   - **S3**: Bucket, Access Key ID, Secret Access Key, Region y el Prefijo de clave (la "carpeta" dentro del bucket).
5. Dejá marcada la casilla **Activo**.
6. Presioná **Crear configuración**.

> [!TIP]
> Configurá más de un destino (por ejemplo, un SFTP y un S3): si uno falla, el otro sigue recibiendo copias.

## Probar la conexión

1. En la tabla **Configuraciones guardadas**, presioná **Test** en la fila del destino.
2. El panel solo lista el directorio remoto (no sube nada) y te muestra el resultado arriba.

## Hacer un backup manual

1. En la tabla, presioná **Backup ahora** en el destino elegido.
2. Esperá el mensaje de confirmación. La copia se guarda en el destino con un nombre del tipo `panel-<fecha-y-hora>.db`.
3. Si algo falla, el motivo aparece en el mensaje y en la columna **Último error** de la tabla.

## Backup automático

- Corre **solo cada 6 horas** mientras el panel está encendido. No hay horario que configurar ni casilla de "diario": alcanza con tener el destino **Activo**.
- Si tenés las notificaciones de Slack configuradas, el panel avisa por ahí si el backup automático salió bien o falló.
- Para pausar un destino sin borrarlo, presioná **Desactivar**. Para reactivarlo, **Activar**.

## Cómo restaurar (lo hace quien administra el servidor)

La pantalla **no** tiene restauración. Las copias quedan en tu SFTP o S3 con nombre `panel-<fecha-y-hora>.db`. Para volver atrás, quien administra el servidor tiene que copiar ese archivo de vuelta al lugar donde el panel guarda su base de datos y reiniciar el panel. Si no sabés quién lo administra, pedile ayuda a esa persona antes de tocar nada.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Faltan host o username para SFTP" | Faltan datos del servidor SFTP | Editá la configuración y completalos |
| "Falta bucket para S3" | No cargaste el bucket | Editá la configuración y poné el nombre del bucket |
| Error de autenticación en el mensaje | Usuario/clave o Access/Secret incorrectos | Verificá las credenciales y presioná **Test** |
| No corre el backup automático | El panel estaba apagado en ese momento | El backup corre cada 6 horas solo con el panel encendido; usá **Backup ahora** si necesitás una copia ya |
| "Base de datos no encontrada" | El panel no encuentra su propia base | Avisale a quien administra el servidor |

## Véase también

- [SLACK_NOTIFICATIONS](/admin/docs/guides/SLACK_NOTIFICATIONS.md) — avisos de resultado por Slack.
- [SERVER_SETTINGS](/admin/docs/guides/SERVER_SETTINGS.md) — ajustes generales del servidor.
- [UPDATES](/admin/docs/guides/UPDATES.md) — actualizaciones del sistema.
