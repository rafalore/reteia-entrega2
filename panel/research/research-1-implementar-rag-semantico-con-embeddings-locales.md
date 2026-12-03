# Investigación #1: Implementar RAG semantico con embeddings locales

**Objetivo:** Mejorar la generacion de contenido usando contexto relevante del sitio web

---

## Informe SOTA

Este informe técnico está diseñado específicamente para el equipo de ingeniería de **Comway**, considerando nuestro stack tecnológico actual (**Bun + Hono + SQLite**) y nuestro enfoque de "IA aplicada real": soluciones que resuelvan problemas sin depender excesivamente de APIs externas costosas o con latencia variable.

---

# Informe Técnico: Implementación de RAG Semántico con Embeddings Locales

**Para:** Equipo de Desarrollo Comway  
**Asunto:** Optimización de generación de contenido mediante Recuperación Aumentada por Generación (RAG) con modelos locales.  
**Objetivo:** Implementar un motor de contexto para el panel de administración que utilice la base de conocimientos de Comway (web, casos de éxito, manuales técnicos) para alimentar la generación de contenido en LinkedIn y Blog.

---

## 1. Resumen Ejecutivo

El desafío actual es que los LLMs genéricos (GPT-4, Claude) no conocen la especificidad de Comway: nuestros proyectos en minería a 4000 msnm, nuestro uptime del 99.9%, o la terminología exacta de nuestro stack de ingeniería. 

La implementación de **RAG (Retrieval-Augmented Generation) Semántico** permite inyectar este conocimiento en el prompt de forma dinámica. Al utilizar **embeddings locales**, eliminamos la dependencia de APIs de terceros para la fase de "comprensión" de nuestros datos, garantizando:
1. **Privacidad total:** Los datos de nuestros clientes y proyectos no salen del servidor para ser vectorizados.
2. **Latencia mínima:** La búsqueda semántica es local.
3. **Costo cero de vectorización:** No pagamos por cada fragmento de texto procesado.

---

## 2. Estado del Arte (SOTA): Metodologías y Enfoques

Actualmente, el SOTA se divide en tres enfoques principales para la recuperación de contexto:

### A. RAG Tradicional (Dense Retrieval)
Se transforman los documentos en vectores (embeddings) y se busca la similitud de coseno.
*   **Pros:** Muy eficiente para encontrar conceptos relacionados aunque no compartan palabras exactas.
*   **Contras:** Puede perder detalles específicos (como un número de CUIT o un modelo de cámara) si el modelo de embedding es muy generalista.

### B. Hybrid Search (Dense + Sparse)
Combina la búsqueda semántica (embeddings) con la búsqueda tradicional de palabras clave (BM25/Full-text search).
*   **Pros:** Es el estándar de oro actual. La búsqueda semántica entiende el "sentido" y la búsqueda de palabras clave asegura que términos técnicos exactos (ej: "H.265+", "LoRaWAN") se encuentren siempre.
*   **Contras:** Mayor complejidad en la implementación y en el ranking de resultados.

### C. Re-ranking (Two-stage Retrieval)
Se recuperan los top-N resultados con un modelo rápido y luego un modelo más pesado (Cross-Encoder) los re-ordena para mayor precisión.
*   **Pros:** Máxima precisión en el contexto entregado al LLM.
*   **Contras:** Añade latencia al proceso de generación.

---

## 3. Stack Tecnológico Recomendado (Bun/TS/SQLite)

Dado que nuestro panel usa **Bun** y **SQLite**, no necesitamos montar un cluster pesado de bases de datos vectoriales (como Pinecone o Milvus). La arquitectura debe ser ligera:

*   **Base de Datos Vectorial:** **`sqlite-vec`** o la extensión **`fts5`** (Full-Text Search) de SQLite. 
    *   *Nota:* `sqlite-vec` es la opción moderna para manejar vectores directamente en SQLite, permitiendo hacer búsquedas de similitud de coseno en el mismo motor donde tenemos los borradores.
*   **Motor de Embeddings (Local):** **Transformers.js**. 
    *   Permite ejecutar modelos de Hugging Face directamente en el entorno de Bun/Node mediante ONNX Runtime. Es ideal para nuestro stack porque es TypeScript-native.
    *   *Modelo recomendado:* `all-MiniLM-L6-v2` (rápido, ligero, excelente para embeddings de frases/párrafos).
*   **Orquestación:** **LangChain.js** o **LlamaIndex.TS**. 
    *   Aunque son "pesadas", ofrecen abstracciones de alto nivel para el proceso de *chunking* (división de texto) y *retrieval*. Para un panel ligero, una implementación manual con funciones de utilidad en TS suele ser más eficiente.

---

## 4. Mejores Prácticas: Seguridad y Escalabilidad

*   **Chunking Estratégico (Semantic Chunking):** No dividir el texto por número de caracteres, sino por "sentido". Un párrafo sobre "Energía Solar" no debe cortarse a la mitad, porque el embedding perdería el contexto.
*   **Seguridad de Datos:** El proceso de embedding debe ocurrir en el servidor (side-car o proceso de fondo en Bun). Nunca enviar el contenido de un cliente a una API externa para vectorizar.
*   **Escalabilidad:** SQLite es excelente para un panel de administración. Si el volumen de documentos crece a millones, la transición a **pgvector (PostgreSQL)** es transparente debido a que la lógica de aplicación estará desacoplada.
*   **Limpieza de Contexto:** Implementar un paso de "limpieza" para eliminar ruido HTML/Markdown antes de la vectorización para evitar que el modelo aprenda ruido.

---

## 5. Plan de Implementación Paso a Paso

### Fase 1: Ingesta y Procesamiento (Pipeline de Conocimiento)
1.  **Crawler/Parser:** Un script en Bun que recorra la web de Comway y extraiga el contenido limpio.
2.  **Chunking:** Dividir los textos en fragmentos de ~500-800 tokens con un solapamiento (overlap) del 10% para mantener la continuidad semántica.
3.  **Vectorización Local:** Usar `Transformers.js` para generar los embeddings de cada fragmento.
4.  **Almacenamiento:** Guardar el texto original + el vector resultante en `sqlite-vec`.

### Fase 2: Integración en el Panel (Flujo de Generación)
1.  **Input del Usuario:** El usuario escribe: *"Escribí un post para LinkedIn sobre nuestros proyectos de minería"*.
2.  **Query Embedding:** Convertir la consulta del usuario en un vector usando el mismo modelo local.
3.  **Similarity Search:** Buscar en SQLite los 3-5 fragmentos más cercanos al vector de la consulta.
4.  **Prompt Augmentation:** Construir el prompt final:
    > "Sos un experto en comunicación de Comway. Usá la siguiente información técnica para redactar un post: [CONTEXTO RECUPERADO]. El tono debe ser profesional y cercano."
5.  **LLM Call:** Enviar el prompt enriquecido a la API (OpenAI/Anthropic) para la generación final.

---

## 6. Criterios de Éxito (KPIs)

Para saber si la implementación fue exitosa, mediremos:

1.  **Fidelidad (Faithfulness):** ¿La IA inventó datos que no están en el sitio web? (Alucinaciones). El objetivo es < 5% de errores factuales.
2.  **Relevancia del Contexto:** Al realizar una búsqueda, ¿los fragmentos recuperados realmente responden a la pregunta? (Evaluado mediante pruebas manuales de QA).
3.  **Latencia de Respuesta:** El tiempo desde que el usuario hace clic en "Generar" hasta que recibe el borrador (el proceso de RAG no debe sumar más de 1-2 segundos al tiempo de respuesta del LLM).
4.  **Reducción de Edición Manual:** ¿Cuántas veces el usuario tiene que corregir datos técnicos en el borrador antes de publicar? (Menos correcciones = mejor RAG).

---

## Plan de implementación

¡Qué hacés! Acá tenés el plan de ataque detallado para implementar el motor de **RAG Semántico** en el panel de administración de Comway. 

El enfoque es "lean": vamos a mantener el stack de **Bun + Hono + SQLite** sin meterle complejidad innecesaria de infraestructura, pero asegurando que la IA no alucine y sepa exactamente qué es un "enlace PTP" o un "SLA del 99.5%".

---

# 🚀 Plan de Implementación: Motor RAG Semántico (Comway Style)

## 📋 Resumen Técnico
- **Runtime**: Bun
- **Framework**: Hono
- **DB**: SQLite + `sqlite-vec` (para vectores) + `fts5` (para búsqueda híbrida)
- **Embeddings**: `Transformers.js` (Local via ONNX)
- **Orquestación**: Implementación custom (sin overhead de LangChain)

---

## 📦 1. Dependencias a instalar
Ejecutá esto en la raíz del proyecto del panel:

```bash
bun add @xenova/transformers sqlite-vec
# Nota: sqlite-vec requiere la carga de la extensión en el runtime
```

---

## 🗄️ 2. Migraciones de Base de Datos
Necesitamos una tabla que soporte tanto el texto plano (para el usuario) como el vector (para la IA).

**Ruta:** `panel/src/db/migrations/20241027_add_vector_search.sql`

```sql
-- Habilitar FTS5 para búsqueda de palabras clave (Hybrid Search)
-- Habilitar sqlite-vec para búsqueda semántica

-- Tabla de fragmentos de conocimiento (Knowledge Chunks)
CREATE TABLE knowledge_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,           -- El texto limpio
    metadata TEXT,                  -- JSON con origen (url, tipo de servicio, proyecto)
    embedding BLOB,                 -- El vector generado por Transformers.js
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Índice de búsqueda de texto completo (Sparse Search)
CREATE VIRTUAL TABLE knowledge_fts USING fts5(content, content_id UNINDEXED);
```

---

## 🛠️ 3. Arquitectura de Archivos y Lógica

### A. El Motor de Embeddings (Core)
Este módulo se encarga de que la IA "entienda" el texto localmente.

**Ruta:** `panel/src/lib/ai/embedder.ts`
- **Función `generateEmbedding(text: string)`**: Utiliza `@xenova/transformers` con el modelo `all-MiniLM-L6-v2` para devolver un `Float32Array`.
- **Función `cleanText(rawText: string)`**: Limpia HTML y caracteres extraños para que el vector sea puro.

### B. El Pipeline de Ingesta (Worker)
Un script que corre en segundo plano para procesar los datos de la web de Comway.

**Ruta:** `panel/src/lib/ai/ingest.ts`
- **Función `processDocument(html: string)`**:
    1. Parsea el HTML.
    2. Aplica **Semantic Chunking**: Divide por párrafos o bloques lógicos (no por caracteres).
    3. Genera embeddings para cada bloque.
    4. Inserta en `knowledge_chunks` y en `knowledge_fts`.

### C. La Capa de Recuperación (Retriever)
El corazón del RAG.

**Ruta:** `panel/src/lib/ai/retriever.ts`
- **Función `searchContext(query: string)`**:
    1. Genera embedding de la `query`.
    2. **Hybrid Search**: 
        - Ejecuta `SELECT... ORDER BY distance` en `sqlite-vec`.
        - Ejecuta `SELECT... MATCH` en `knowledge_fts`.
    3. Combina resultados (Reranking simple) y devuelve los 3 fragmentos más relevantes.

### D. La API de Generación (Hono Route)
El endpoint que llamará el frontend del panel.

**Ruta:** `panel/src/routes/ai.ts`
- **Ruta `POST /generate-content`**:
    - **Payload**: `{ prompt: string, context_type: 'linkedin' | 'blog' }`
    - **Lógica**:
        1. `const context = await searchContext(prompt);`
        2. `const finalPrompt = \`Sos un experto en comunicación de Comway. Usá este contexto: ${context} para responder: ${prompt}\`;`
        3. `const response = await callLLM(finalPrompt);`
        4. Retorna el texto.

---

## 🚀 4. Pasos de Implementación (Roadmap)

### Fase 1: Setup de Datos (Día 1)
1. [ ] Crear la migración de SQLite.
2. [ ] Implementar `embedder.ts` y verificar que genera vectores de la misma dimensión que el modelo.
3. [ ] Crear el script `ingest.ts` y cargarlo con los datos actuales de `comway.com.ar` (proyectos de minería, servicios, etc.).

### Fase 2: El Motor de Búsqueda (Día 2)
1. [ ] Implementar la lógica de `Hybrid Search` en `retriever.ts`.
2. [ ] Crear un script de test que compare una búsqueda por palabra clave vs. una búsqueda semántica para validar que el contexto es el correcto.

### Fase 3: Integración al Panel (Día 3)
1. [ ] Crear el endpoint en Hono.
2. [ ] Conectar el frontend del panel de administración con el nuevo endpoint.
3. [ ] Implementar el "Loading State" en el UI mientras la IA procesa.

---

## ✅ 5. Plan de Pruebas (QA)

1.  **Prueba de Alucinación**: Preguntar al sistema algo que **no** esté en la base de datos (ej: "Comway vende helados"). El sistema debe responder que no tiene esa información, no inventar.
2.  **Prueba de Precisión Técnica**: Preguntar por "Redundancia en minería". Verificar que el contexto recuperado mencione los "4000 msnm" y el "uptime del 99.9%".
3.  **Prueba de Performance**: El tiempo de `searchContext` debe ser $< 200ms$ en local.
4.  **Prueba de Stress**: Cargar 100 chunks de texto y verificar que el consumo de RAM de Bun se mantiene estable.

---

**💡 Nota para el Dev:** 
*No te olvides de que `sqlite-vec` es una extensión. Si estás en un entorno de despliegue, asegurate de que el binario esté disponible en el contenedor/servidor. Si usás Docker, agregalo en el Dockerfile.*
