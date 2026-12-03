# Investigación #2: Implementar generacion de imagenes con IA para posts

**Objetivo:** Crear hero images automaticas para blog y LinkedIn

---

## Informe SOTA

Este informe técnico está diseñado para ser integrado en la hoja de ruta de desarrollo del panel de administración de **Comway SRL**. El objetivo es automatizar la creación de activos visuales de alta calidad (Hero Images) que mantengan la estética profesional de la empresa, evitando el "look genérico de IA" y garantizando la coherencia de marca.

---

# Informe Técnico: Implementación de Generación de Imágenes con IA para Contenido Editorial

**Para:** Equipo de Desarrollo - Comway SRL  
**Asunto:** Automatización de Hero Images para Blog y LinkedIn  
**Estado:** Propuesta Técnica (SOTA)

---

## 1. Resumen Ejecutivo
El objetivo es integrar una capacidad de generación de imágenes mediante modelos de difusión en el panel administrativo actual (Bun + Hono). La meta no es solo "generar una imagen", sino automatizar el flujo desde un borrador de texto hacia una pieza visual que sirva como *Hero Image*. Esto reducirá la carga operativa del equipo de marketing y asegurará que cada post de LinkedIn o Blog tenga un soporte visual único, evitando el uso de bancos de imágenes saturados.

## 2. Estado del Arte (SOTA): Metodologías y Modelos
Actualmente, la generación de imágenes ha pasado de modelos experimentales a modelos de producción con control semántico preciso.

### A. Modelos de Difusión (Latent Diffusion Models)
*   **Stable Diffusion XL (SDXL) / SD3:** El estándar de la industria para despliegue local o controlado. Permite un control total mediante *LoRA* (Low-Rank Adaptation) para entrenar al modelo con la estética visual de Comway.
*   **DALL-E 3 (OpenAI):** Excelente comprensión de lenguaje natural (prompt adherence). Es ideal para entender conceptos abstractos de tecnología (ej: "redes neuronales conectando una ciudad"), pero carece de control estético granular.
*   **Midjourney (v6):** Considerado el líder en calidad artística y estética. Sin embargo, su integración vía API es limitada/indirecta, lo que lo hace menos apto para un flujo automatizado de backend.

### Tabla Comparativa de Enfoques

| Metodología | Pros | Contras | Ideal para... |
| :--- | :--- | :--- | :--- |
| **API de Terceros (OpenAI/Stability)** | Implementación inmediata, sin gestión de infraestructura de GPU. | Costo por imagen, menor control sobre la "estética Comway". | Prototipado rápido y posts genéricos. |
| **Self-Hosted (SDXL en GPU propia)** | Control total, privacidad de datos, costo marginal cero tras inversión inicial. | Alta complejidad de infraestructura, requiere GPUs potentes (NVIDIA A100/H100 o similares). | Generación masiva con estilo de marca específico. |
| **Hybrid (Fine-tuned via API)** | Equilibrio entre facilidad y control estético. | Costo intermedio. | El "Sweet Spot" para Comway. |

## 3. Stack Tecnológico Recomendado (Integración Bun/TS)
Dado que el panel usa **Bun + Hono + SQLite**, la arquitectura debe ser asíncrona para no bloquear el hilo principal durante la generación (que puede tardar de 5 a 30 segundos).

*   **Orquestación de API:** `fetch` nativo de Bun (es extremadamente rápido).
*   **Procesamiento de Prompts:** Integración con la API de **OpenAI (GPT-4o)** para transformar el borrador del post en un "Visual Prompt" altamente descriptivo antes de enviarlo al generador de imágenes.
*   **Motor de Imagen:** 
    *   *Opción A (Escalable):* **Stability AI API (SDXL)**. Es robusta y tiene excelente documentación para TS.
    *   *Opción B (Control total):* **Replicate API**. Permite correr modelos personalizados (como un LoRA de Comway) de forma serverless.
*   **Almacenamiento de Assets:** No guardar las imágenes en SQLite. Usar **S3-compatible storage** (AWS S3 o Cloudflare R2) y guardar solo la URL en la base de datos.
*   **Cola de Tareas (Task Queue):** Dado que Hono es ligero, se recomienda usar un patrón de *Polling* o *WebSockets* para avisar al frontend cuando la imagen esté lista, evitando que el usuario espere con la pantalla congelada.

## 4. Mejores Prácticas y Consideraciones

### Seguridad y Escalabilidad
*   **Rate Limiting:** Implementar límites de generación por usuario/sesión para evitar gastos imprevistos en APIs de terceros.
*   **Sanitización de Prompts:** Validar que el texto generado por la IA no contenga términos prohibidos que puedan banear la cuenta de la API.
*   **Async Workflow:** La generación de imagen **debe** ser un proceso en segundo plano. El usuario hace clic en "Generar", el servidor devuelve un `202 Accepted`, y el frontend consulta el estado.

### Coherencia de Marca (Brand Consistency)
Para que las imágenes no parezcan "dibujos de IA", se debe implementar un **System Prompt de Estética**:
> *"Estilo: Fotografía industrial de alta tecnología, iluminación cinematográfica, paleta de colores: azul corporativo, gris oscuro y blanco. Ángulo: gran angular. Estética: Limpia, profesional, minimalista."*

## 5. Plan de Implementación Paso a Paso

1.  **Fase 1: El "Prompt Engineer" (Semana 1):** Implementar un servicio en el backend que tome el texto del post y, mediante GPT-4o, devuelva un prompt optimizado para Stable Diffusion.
2.  **Fase 2: Integración de API (Semana 2):** Conectar el panel con la API de Stability AI o Replicate para recibir la imagen. Implementar el almacenamiento en Cloudflare R2.
3.  **Fase 3: Interfaz de Revisión (Semana 3):** Crear en el panel de administración una vista de "Galería de Borradores" donde el usuario vea la imagen generada, pueda pedir una "variación" o la descarte.
4.  **Fase 4: Automatización de Post (Semana 4):** Implementar el flujo completo: *Escribir Post $\rightarrow$ Generar Prompt $\rightarrow$ Generar Imagen $\rightarrow$ Asignar a Hero Image del Blog/LinkedIn*.

## 6. Criterios de Éxito (KPIs)

*   **Tiempo de producción:** Reducción del tiempo dedicado a la búsqueda/creación de imágenes en un 80%.
*   **Tasa de Aceptación:** % de imágenes generadas que se usan efectivamente en el post final sin necesidad de re-generar.
*   **Consistencia Visual:** Auditoría visual mensual para asegurar que las imágenes mantienen la paleta de colores y el tono de Comway.
*   **Costo por Asset:** Mantener el costo de generación por imagen por debajo de un umbral definido (ej. \$0.05 USD).

---

## Plan de implementación

Este es el **Plan de Implementación Técnica** para el módulo de generación de *Hero Images*. El plan está diseñado para ser ejecutado por un desarrollador senior o un asistente de IA con capacidades de codificación, siguiendo la arquitectura actual de **Comway SRL** (Bun + Hono + SQLite).

---

# 🚀 Plan de Implementación: Módulo "Comway Visual Engine"

## 🛠 Contexto Técnico
- **Runtime**: Bun
- **Framework Web**: Hono
- **Base de Datos**: SQLite (vía D1 o local)
- **Storage**: Cloudflare R2 (S3 Compatible)
- **Modelos**: GPT-4o (Prompt Engineering) + Stability AI API (Image Gen)

---

## 📦 1. Dependencias a Instalar
Ejecutar en la raíz del proyecto:
```bash
bun add @libsql/client @aws-sdk/client-s3 dotenv
# Para tipos de TypeScript
bun add -d @types/node
```

---

## 📂 2. Estructura de Archivos (Filesystem)

Se deben crear/modificar los siguientes archivos para mantener el orden:

```text
panel/
├── src/
│   ├── services/
│   │   ├── ai-prompt.service.ts      # Lógica de GPT-4o (Texto -> Prompt Visual)
│   │   ├── image-gen.service.ts      # Lógica de Stability AI (Prompt -> Imagen)
│   │   └── storage.service.ts        # Lógica de Cloudflare R2 (Upload)
│   ├── routes/
│   │   └── ai.routes.ts              # Endpoints de la API (Hono)
│   ├── types/
│   │   └── ai.types.ts               # Interfaces de TypeScript
│   └── db/
│       └── schema.sql                # Migraciones de base de datos
├──.env                              # Variables de entorno (Secretos)
└──...
```

---

## 🗄️ 3. Base de Datos (Migraciones)

Necesitamos trackear el estado de las imágenes, ya que el proceso es asíncrono.

**Archivo:** `panel/src/db/schema.sql`
```sql
-- Tabla para gestionar el estado de la generación de imágenes
CREATE TABLE IF NOT EXISTS image_generation_jobs (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL,
    status TEXT CHECK(status IN ('pending', 'processing', 'completed', 'failed')) DEFAULT 'pending',
    original_prompt TEXT,
    visual_prompt TEXT,
    image_url TEXT,
    error_message TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## ⚙️ 4. Lógica de Implementación (Core)

### A. El "Cerebro" (Prompt Engineering)
**Archivo:** `panel/src/services/ai-prompt.service.ts`
*   **Función:** `transformTextToVisualPrompt(text: string): Promise<string>`
*   **Lógica:** Enviar el borrador del post a GPT-4o con el **System Prompt de Estética Comway** (incluido en el informe técnico) para obtener un prompt optimizado para SDXL.

### B. El "Motor" (Generación)
**Archivo:** `panel/src/services/image-gen.service.ts`
*   **Función:** `generateImage(visualPrompt: string): Promise<Buffer>`
*   **Lógica:** Llamada a la API de Stability AI usando `fetch` de Bun. Debe incluir parámetros de estilo (aspect ratio 16:9, alta resolución).

### C. El "Depósito" (Storage)
**Archivo:** `panel/src/services/storage.service.ts`
*   **Función:** `uploadToR2(buffer: Buffer, fileName: string): Promise<string>`
*   **Lógica:** Subir el buffer de la imagen a Cloudflare R2 y retornar la URL pública.

### D. El "Tráfico" (API Endpoints)
**Archivo:** `panel/src/routes/ai.routes.ts`
*   `POST /api/ai/generate`: Recibe `post_id` y `text`. 
    *   1. Crea registro en `image_generation_jobs` como `pending`.
    *   2. Inicia proceso asíncrono (no bloqueante).
    *   3. Devuelve `202 Accepted` con el `job_id`.
*   `GET /api/ai/job/:id`: Devuelve el estado (`pending`, `completed`, etc.) y la `image_url`.

---

## 🧪 5. Pasos de Prueba (Testing Plan)

Para asegurar que no rompemos nada en el panel de Comway, seguir este orden:

1.  **Test de Prompt (Unitario):**
    *   Input: "Cómo la IA está cambiando la minería".
    *   Expected: Un prompt largo que mencione "fotografía industrial, azul corporativo, minería, alta tecnología".
2.  **Test de Flujo Asíncrono (Integración):**
    *   Llamar al endpoint `POST /api/ai/generate`.
    *   Verificar que la respuesta sea inmediata (`202`) y que el registro en SQLite cambie de `pending` a `processing`.
3.  **Test de Almacenamiento:**
    *   Verificar que la imagen generada aparezca físicamente en el bucket de R2 y que la URL sea accesible desde el navegador.
4.  **Test de Resiliencia:**
    *   Simular un error de API (desconectar internet o clave inválida) y verificar que el `status` en la DB cambie a `failed` con el error correspondiente.

---

## ⚠️ Notas para el Desarrollador
- **Seguridad:** No expongas las API Keys en el frontend. Todo debe pasar por el backend de Hono.
- **Performance:** El uso de `Bun.fetch` es mandatorio para la velocidad de las peticiones a las APIs de IA.
- **UX:** El frontend debe implementar un *polling* (consultar cada 3 segundos) o un WebSocket para mostrar la imagen apenas esté lista.
