# Investigación #11: test investigacion

**Objetivo:** probar

---

## Informe SOTA

### 1. Resumen ejecutivo del tema
En el desarrollo de paneles de administración que integran IA, el "test de investigación" se refiere a la validación sistemática de la lógica de negocio (prompt engineering, parsing de respuestas de LLM) y la consistencia de los datos. Para un stack basado en **Bun, Hono y SQLite**, el enfoque moderno se desplaza de los tests de unidad tradicionales hacia el **Testing de Integración de Flujos** y el **Evaluación de LLM (LLM-as-a-judge)**.

### 2. Metodologías actuales (SOTA)
*   **Property-Based Testing:** En lugar de probar un valor específico, se prueban propiedades que deben cumplirse (ej: "el contenido generado por la IA siempre debe tener un formato Markdown válido").
    *   *Pros:* Encuentra casos de borde que el desarrollador ignora.
    *   *Contras:* Complejidad de implementación inicial.
*   **E2E (End-to-End) con Playwright:** Simulación de la experiencia del usuario en el HTML renderizado por el servidor.
    *   *Pros:* Valida que el flujo "Generar -> Revisar -> Publicar" funcione visualmente.
    *   *Contras:* Ejecución más lenta.
*   **LLM-as-a-judge (Evaluación de IA):** Uso de un modelo superior (ej. GPT-4o) para evaluar si la respuesta del modelo integrado en el panel cumple con el tono de Comway.
    *   *Pros:* Valida la calidad semántica y el tono profesional.
    *   *Contras:* Costo de API y latencia.

### 3. Herramientas recomendadas (Stack Bun/TS/SQLite)
*   **Test Runner:** `Bun Test` (nativo, extremadamente rápido, compatible con API de Jest).
*   **E2E:** `Playwright` (estándar de la industria para testing de UI).
*   **Database Mocking/Testing:** `Better-SQLite3` (si se usa directamente) o el driver nativo de `Bun` con archivos `.db` temporales en memoria.
*   **Validación de Esquema:** `Zod` (crítico para asegurar que la salida de la IA coincide con el modelo de datos).

### 4. Mejores prácticas y seguridad
*   **Sandboxing de Base de Datos:** Nunca ejecutar tests contra la base de datos de producción. Usar una base de datos SQLite en memoria (`:memory:`) para tests de integración.
*   **Determinismo en IA:** Usar `temperature: 0` en los tests de integración para evitar la variabilidad de la IA durante la fase de prueba.
*   **Seguridad:** Validar que los tests no expongan claves de API (OpenAI/Anthropic) mediante variables de entorno (`.env.test`).

### 5. Criterios para medir éxito
*   **Code Coverage:** >80% en la lógica de servicios (IA y DB).
*   **Reliability Score:** Porcentaje de respuestas de la IA que pasan la validación de esquema Zod.
*   **Zero Regression:** Los cambios en el prompt no deben romper el formato de publicación en el blog.

---

---

## Plan de implementación

El objetivo es implementar una suite de pruebas que valide la generación de contenido y la persistencia en SQLite.

### 1. Archivos a crear o modificar
*   `panel/src/services/ai.ts`: Lógica de llamadas a la IA.
*   `panel/src/services/db.ts`: Lógica de persistencia en SQLite.
*   `panel/src/types/content.ts`: Esquemas de validación con Zod.
*   `panel/tests/ai.test.ts`: Tests de unidad para la lógica de prompts.
*   `panel/tests/integration.test.ts`: Tests de integración (IA + DB).
*   `panel/tests/e2e/flow.spec.ts`: Tests de flujo completo con Playwright.

### 2. Funciones y claves a implementar
*   `generateContent(prompt: string): Promise<Content>`: Debe validar la salida con Zod antes de retornar.
*   `saveDraft(content: Content): Promise<void>`: Debe manejar errores de integridad de SQLite.
*   `validateTone(text: string): boolean`: Función utilitaria para verificar la presencia de palabras prohibidas (jerga, lunfardo).

### 3. Migraciones de base de datos
Para los tests, se creará un esquema temporal:
```sql
CREATE TABLE IF NOT EXISTS content_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT CHECK(status IN ('draft', 'published')) DEFAULT 'draft',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 4. Dependencias a instalar
Ejecutar en el directorio `panel/`:
```bash
# Para testing de lógica y tipos
bun add -d vitest zod # O usar bun test directamente

# Para testing de integración y E2E
bun add -d playwright @playwright/test
bun exec playwright install
```

### 5. Pasos de prueba (Workflow para la IA)

1.  **Paso 1: Test de Unidad (Lógica de IA)**
    *   Ejecutar `bun test panel/tests/ai.test.ts`.
    *   *Verificar:* Que el parser de Markdown de la IA no rompa si la IA devuelve texto extra fuera de los delimitadores.

2.  **Paso 2: Test de Integración (Servicio + DB)**
    *   Ejecutar `bun test panel/tests/integration.test.ts`.
    *   *Verificar:* Que un objeto generado por el servicio de IA pueda ser insertado en una base de datos SQLite en memoria sin errores de tipo.

3.  **Paso 3: Test de Flujo (E2E)**
    *   Ejecutar `bun exec playwright test`.
    *   *Verificar:* Que al hacer clic en "Generar" en el panel de administración, el contenido aparezca en el área de edición y pueda guardarse.

4.  **Paso 4: Validación de Calidad (Opcional/Manual)**
    *   Revisar que el contenido generado no contenga términos fuera del "Tono de comunicación" definido en el Master Prompt de Comway.
