# Investigación #9: Implementar editor markdown con preview

**Objetivo:** Mejorar la edicion de borradores

---

## Informe SOTA

### 1. Resumen ejecutivo
El estado del arte en edición de contenido Markdown ha evolucionado de simples áreas de texto a entornos de **WYSIWYG híbridos** o **Editores de Bloques**. Para un panel de administración que genera contenido con IA, el desafío no es solo escribir, sino la **sincronización del estado** entre el editor de texto y la vista previa, y la capacidad de procesar extensiones de Markdown (como tablas complejas o diagramas Mermaid para arquitectura de red) sin comprometer la seguridad del cliente.

### 2. Opciones/Metodologías Actuales (SOTA)
*   **A. Editor de Doble Panel (Split View):** El clásico editor de texto a la izquierda y el renderizado a la derecha.
    *   *Pros:* Máximo control sobre la sintaxis; ideal para redactores técnicos.
    *   *Contras:* Consume más espacio en pantalla; requiere sincronización manual de scroll.
*   **B. Editor de Edición "In-place" (WYSIWYG Markdown):** La sintaxis desaparece mientras escribís (estilo Notion/Typora).
    *   *Pros:* Experiencia de usuario superior; menos fatiga visual.
    *   *Contras:* Muy complejo de implementar desde cero; riesgo de "romper" la sintaxis Markdown al editar.
*   **C. Editor de Bloques (Block-based):** El contenido se divide en fragmentos (párrafo, imagen, código).
    *   *Pros:* Perfecto para integrar outputs de IA (ej. un bloque de código Python o un diagrama de flujo).
    *   *Contras:* Sobrecarga de datos (JSON complejo) en lugar de un string plano.

### 3. Herramientas recomendadas para el stack Comway
Dado que usamos **Server-side HTML** con Hono, la mejor estrategia es un enfoque **Client-side Lightweight**:
*   **Editor:** `CodeMirror 6` (el estándar de la industria, altamente modular y accesible) o `Milkdown` (si se busca una experiencia tipo Notion pero basada en Markdown).
*   **Parsing/Rendering:** `markdown-it` o `remark` (extensibles para soportar sintaxis de Comway como bloques de código de IA).
*   **Sincronización:** `Intersection Observer API` para scroll sincronizado.

### 4. Mejores prácticas y seguridad
*   **Sanitización (Crucial):** El contenido generado por IA puede contener scripts maliciosos. Es obligatorio usar `DOMPurify` en el cliente o `isomorphic-dompurify` antes de renderizar la preview.
*   **Debounce:** No renderizar la preview en cada pulsación de tecla; implementar un *debounce* de 300ms para no saturar el hilo principal.
*   **Escalabilidad:** Guardar el contenido en SQLite como `TEXT` (Markdown plano) para mantener la simplicidad y portabilidad.

### 5. Criterios para medir éxito
*   **Latencia de Preview:** < 100ms desde que se deja de escribir.
*   **Fidelidad:** El renderizado visual debe ser idéntico al HTML final que se publicará en la web de Comway.
*   **Usabilidad:** Reducción del tiempo de revisión de borradores generados por IA.

---

---

## Plan de implementación

El objetivo es implementar un editor de doble panel con renderizado en tiempo real y sanitización de contenido.

### 1. Archivos a crear o modificar
*   `panel/src/components/Editor/MarkdownEditor.ts`: Lógica del cliente (CodeMirror).
*   `panel/src/components/Editor/Preview.ts`: Lógica de renderizado y sanitización.
*   `panel/src/views/editor.html`: La estructura HTML del editor.
*   `panel/src/routes/posts.ts`: Rutas de Hono para guardar/cargar borradores.

### 2. Funciones/rutas/claves a implementar
*   **Frontend (Client-side):**
    *   `updatePreview()`: Función con *debounce* que toma el valor de CodeMirror, lo pasa por `markdown-it` y luego por `DOMPurify`.
    *   `syncScroll()`: Función para sincronizar el scroll del editor con la preview.
*   **Backend (Hono):**
    *   `POST /api/posts/draft`: Recibe el string Markdown y lo guarda en SQLite.
    *   `GET /api/posts/:id/draft`: Recupera el borrador para edición.

### 3. Migraciones de base de datos
Si no existe la tabla de borradores, ejecutar:
```sql
CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    content TEXT NOT NULL, -- Aquí va el Markdown
    status TEXT CHECK(status IN ('draft', 'published')) DEFAULT 'draft',
    author_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 4. Dependencias a instalar
Ejecutar en la raíz del proyecto para el cliente (vía un bundler o directamente si se usa ESM en el cliente):
```bash
# Para el cliente (vía npm/bun si se usa un bundler como esbuild/vite en el frontend)
npm install codemirror markdown-it dompurify
npm install --save-dev @types/markdown-it @types/dompurify
```

### 5. Pasos de prueba
1.  **Prueba de Integración:** Escribir `# Título` en el editor y verificar que en la preview aparezca un `<h1>Título</h1>`.
2.  **Prueba de Seguridad:** Escribir `<script>alert('hack')</script>` en el editor. **Resultado esperado:** El script debe ser eliminado por `DOMPurify` y no ejecutarse.
3.  **Prueba de Persistencia:** Escribir un párrafo, recargar la página y verificar que el contenido se recupere desde SQLite mediante la ruta `GET`.
4.  **Prueba de Rendimiento:** Escribir un documento de +5000 palabras y verificar que la UI no se congele durante la actualización de la preview.
