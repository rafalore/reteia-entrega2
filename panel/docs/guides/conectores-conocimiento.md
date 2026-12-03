---
title: Conectores de conocimiento
description: Traé información de bases de datos, Google Drive o servidores MCP a la base de conocimiento de marca. Cómo crear cada tipo, cómo conseguir la API key y el ID de carpeta de Google, y solución de problemas.
audience: user
tags: [guides, knowledge, connector, conector, gdrive, mcp, sqlite]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Los conectores traen a la base de conocimiento la información que ya tenés escrita en otros lugares, para que la IA de tu marca la use al escribir contenido.

# 🔌 Conectores de conocimiento

## 📝 ¿Qué son?

Un conector es una **fuente externa** que alimenta tu base de conocimiento de marca. En vez de copiar y pegar texto a mano, le decís al panel de dónde salen los datos y él los trae solo.

Hay tres tipos:

- **Base de datos** — lee una base SQLite que esté en este servidor y aprende lo que hay en sus tablas.
- **Google Drive** — lee archivos de una carpeta de Drive: textos planos, planillas CSV, Markdown, PDF, Word y Google Docs.
- **Servidor MCP** — se conecta a un servidor [MCP](https://modelcontextprotocol.io/) (una fuente de datos pensada para IAs) y lee los recursos que publica.

Cada vez que sincronizás un conector, el sistema **reemplaza** las fuentes anteriores de ese conector: tu base de conocimiento queda actualizada, sin duplicados. Si una sincronización falla, se conserva la información anterior y el conector te muestra el error en lenguaje simple.

> [!INFO]
> Hoy las bases de datos soportadas son **SQLite** (archivos `.db`). Postgres y MySQL están en el roadmap y llegan en una próxima versión.

---

## 🚀 Crear un conector

1. Andá a **Configurar → Inteligencia artificial → Conectores** (`/admin/knowledge/connectors`).
2. Elegí el tipo de fuente en el selector.
3. Ponle un **nombre** que te diga qué es (ej: *"Base de clientes"*, *"Drive de marketing"*).
4. Completá los datos de conexión (cambian según el tipo, abajo están los detalles).
5. Tocá **Crear conector**.
6. En la lista, tocá **Test** para comprobar la conexión y **Sincronizar** para traer la información.

Los datos de conexión (claves, rutas) se guardan en este servidor **cifrados en la base local** y nunca se muestran en pantalla.

---

## 🗄️ Base de datos (SQLite)

Solo necesitás la **ruta completa del archivo** `.db` en el servidor, por ejemplo:

```
/home/usuario/datos/clientes.db
```

- Podés usar el botón **Test** para verificar que el panel pueda abrir el archivo antes de sincronizar.
- Al sincronizar, el conector lee **hasta 50 filas por tabla** (para no sobrecargar) y guarda el resultado como una fuente de conocimiento.

---

## 📁 Google Drive

Necesitás dos datos: la **API key** de Google y, si querés una carpeta puntual, el **ID de la carpeta**.

### Sacar la API key (5 minutos)

1. Entrá a [Google Cloud Console](https://console.cloud.google.com/) con tu cuenta de Google.
2. Creá un proyecto nuevo (o elegí uno existente).
3. Andá a **APIs y servicios → Biblioteca**, buscá **Google Drive API** y activala.
4. Andá a **APIs y servicios → Claves**, tocá **Crear credenciales → Clave de API**.
5. Copiá la clave (empieza con `AIza`) y pegala en el campo **API key** del conector.

> [!WARNING]
> La API key identifica a quien la usa ante Google. No la compartas fuera del panel, y si Google la marca como expuesta, generá otra.

### Encontrar el ID de una carpeta

1. Abrí [Google Drive](https://drive.google.com/) en el navegador y entrá a la carpeta que querés usar.
2. Mirá la barra de direcciones: la URL se ve así:
   `https://drive.google.com/drive/folders/1a2B3c4D5e6F7g8H9i0J`
3. Lo que va **después de `folders/`** es el ID: `1a2B3c4D5e6F7g8H9i0J`. Copialo en el campo **ID de la carpeta**.

Si dejás el campo vacío, el conector lee los archivos que la API key puede ver en general.

### Qué archivos lee

| Tipo de archivo | ¿Se lee? |
|---|---|
| Texto (.txt), Markdown (.md), CSV | ✅ Sí |
| PDF (con texto seleccionable) | ✅ Sí |
| Word (.docx) | ✅ Sí |
| Excel (.xlsx) | ✅ Sí (se leen las filas como texto) |
| Google Docs | ✅ Sí (se exporta como texto) |
| Imágenes, presentaciones | ❌ Todavía no |

---

## 🧠 Servidor MCP

MCP (*Model Context Protocol*) es el estándar para que las IAs lean datos de otros sistemas. Necesitás:

- **URL del servidor**: la dirección donde escucha, por ejemplo `https://datos.miempresa.com/mcp`.
- **API key** (opcional): solo si el servidor la pide.

Al sincronizar, el panel saluda al servidor, pide la lista de recursos que publica y lee el texto de cada uno. Ejemplo de servidor público de prueba: `https://mcp.example.com/mcp` (reemplazalo por el tuyo).

---

## ✏️ Sincronizar, probar y borrar

- **Sincronizar**: trae la información ahora. Úsalo después de cambiar archivos o datos en el origen.
- **Test**: comprueba la conexión **sin guardar nada**. Ideal antes de crear el conector o cuando algo deja de funcionar.
- **Borrar**: elimina el conector **y las fuentes de conocimiento que trajo**. Te pide confirmación porque no se puede deshacer.

---

## 🛠️ Resolución de problemas

| Qué ves | Qué significa | Cómo arreglarlo |
|---|---|---|
| `No encontramos el archivo "…"` (base de datos) | La ruta del `.db` no existe o está mal escrita | Revisá la ruta completa en el servidor. Probalá primero con **Test**. |
| `No pudimos abrir "…"` (base de datos) | El archivo existe pero no es una base SQLite válida | Verificá que sea un `.db` de SQLite y que no esté corrupto. |
| `Falta la API key de Google` | Creaste el conector de Drive sin clave | Pegá la API key en la configuración (ver pasos arriba). |
| `Google Drive respondió con error 400` | La API key es inválida o la API de Drive no está activada | Revisá la clave en Cloud Console y activá la **Google Drive API**. |
| `Google Drive respondió con error 403` | La clave es válida pero no tiene permiso para ver esos archivos | Hacé públicos los archivos o compartilos con una cuenta asociada a la clave; revisá el ID de carpeta. |
| `No encontramos archivos soportados…` | La carpeta está vacía o solo tiene tipos que todavía no leemos | Usá TXT, CSV, Markdown, PDF, Word o Google Docs. |
| `Falta la URL del servidor MCP` | Creaste el conector de MCP sin dirección | Pegá la URL completa, que empiece con `http://` o `https://`. |
| `El servidor MCP respondió con error …` | La URL existe pero el servidor rechazó la llamada | Revisá la URL y la API key del servidor; probá con **Test**. |
| `El servidor MCP no publicó ningún recurso` | El servidor funciona pero no expone recursos legibles | Verificá en la documentación del servidor qué recursos publica. |
| La sincronización tarda y termina en error | El servidor externo no responde a tiempo | Hay un límite de 30 segundos por llamada; revisá la conexión del servidor origen. |
| Estado **Con error** en la lista | La última sincronización falló | Tocá el conector: el mensaje de error está escrito abajo del estado. La información anterior sigue guardada. |

---

## ❓ Preguntas frecuentes

**¿La sincronización borra mis datos originales?**
No. El conector solo **lee** la información. Nunca escribe en tu base de datos, Drive ni servidor MCP.

**¿Cuánto texto trae cada sincronización?**
Hasta 20.000 caracteres por fuente (el límite de todas las fuentes de conocimiento). Si tu origen es más grande, alcanza con que la IA lea las primeras filas/archivos para aprender el estilo y los datos principales.

**¿Cada cuánto sincronizo?**
Cuando cambien los datos de origen. No hay sincronización automática todavía: vos tocás el botón cuando quieras actualizar.
