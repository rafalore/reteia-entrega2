# Investigación #3: Implementar AB testing de contenido

**Objetivo:** Generar variantes de posts y elegir la mejor

---

## Informe SOTA

Este informe técnico ha sido diseñado específicamente para el equipo de ingeniería de **Comway**, alineando la implementación de experimentación con el stack tecnológico definido (Bun + Hono + SQLite) y los estándares de calidad de la empresa.

---

# Informe Técnico: Implementación de A/B Testing para Contenido Generado por IA

**Para:** Equipo de Desarrollo Comway  
**Asunto:** Implementación de experimentación de contenido en panel de administración  
**Estado del Arte:** Basado en metodologías de experimentación continua y despliegue progresivo.

---

## 1. Resumen Ejecutivo
El objetivo es integrar una funcionalidad de **A/B Testing de contenido** dentro del panel de administración de Comway. No buscamos solo "probar dos versiones", sino crear un flujo de trabajo donde la IA genere variantes (ej. un post de LinkedIn con tono técnico vs. uno con tono orientado a negocio), el sistema las distribuya de forma controlada y, mediante métricas de interacción, determine cuál es la variante ganadora para su publicación definitiva o reutilización.

Este sistema permitirá a Comway optimizar el ROI de la creación de contenido mediante IA, pasando de una "intuición creativa" a una "decisión basada en datos".

---

## 2. Metodologías y Enfoques (Estado del Arte)

Para un panel de administración con renderizado *server-side*, existen tres enfoques principales:

### A. Split Testing (Tradicional)
Se dividen los usuarios en dos grupos (A y B) de forma aleatoria y se mide la conversión.
*   **Pros:** Muy robusto estadísticamente; fácil de entender.
*   **Contras:** Requiere un volumen alto de tráfico para alcanzar significancia estadística.

### B. Multi-Armed Bandit (MAB) - *Recomendado para IA*
Es un enfoque de aprendizaje por refuerzo. El sistema asigna más tráfico a la variante que está funcionando mejor en tiempo real.
*   **Pros:** Optimiza la conversión *mientras* se realiza el test. Ideal para contenido de tendencia (LinkedIn/Blog) que tiene una vida útil corta.
*   **Contras:** Implementación matemática más compleja que el split testing.

### C. Bayesian Testing
Utiliza probabilidades para determinar la probabilidad de que una variante sea mejor que otra.
*   **Pros:** Permite tomar decisiones con muestras pequeñas (ideal para el volumen de contenido de Comway).
*   **Contras:** Requiere librerías de estadística más avanzadas.

| Metodología | Complejidad | Velocidad de Optimización | Uso Ideal en Comway |
| :--- | :--- | :--- | :--- |
| **Split Testing** | Baja | Lenta | Comparar dos estilos de posts largos en el blog. |
| **Multi-Armed Bandit** | Alta | Muy rápida | Optimizar titulares de posts de LinkedIn. |
| **Bayesian** | Media | Media | Decidir qué variante de IA publicar en redes. |

---

## 3. Stack Tecnológico Recomendado (Bun/TS/SQLite)

Dado que el stack es ligero y de alto rendimiento, la implementación debe evitar la sobrecarga de dependencias externas pesadas.

*   **Motor de Experimentación:**
    *   **Lógica:** Implementación personalizada en **TypeScript** utilizando algoritmos de *Thompson Sampling* (para el enfoque Bandit) o *Chi-squared test* (para validación de resultados).
    *   **Almacenamiento:** **SQLite** (vía `bun:sqlite`) es perfecto para esto. Se crearán tablas de `experiments`, `variants` y `interactions`.
*   **Gestión de Datos:**
    *   **Drizzle ORM:** Para interactuar con SQLite de forma type-safe, facilitando la gestión de esquemas de experimentos.
*   **Tracking de Interacciones:**
    *   **API Endpoint:** Un endpoint rápido en **Hono** (`POST /api/v1/track`) para registrar clics, visualizaciones o "likes" desde el frontend del panel o desde las redes sociales (vía webhooks).
*   **Visualización:**
    *   **Chart.js o Recharts:** Para renderizar los dashboards de rendimiento dentro del panel de administración.

---

## 4. Mejores Prácticas y Seguridad

*   **Escalabilidad en SQLite:** Aunque SQLite es excelente, para el registro de *logs* de interacciones (que pueden ser frecuentes), se recomienda usar una tabla separada de "logs" para evitar bloqueos de escritura en la tabla principal de contenido durante las auditorías de datos.
*   **Determinismo en la IA:** Al generar variantes con IA, se debe asegurar que el *prompt* incluya un parámetro de "temperatura" para garantizar que las variantes sean lo suficientemente distintas para ser testeables, pero lo suficientemente coherentes con el tono de Comway.
*   **Seguridad:** Los endpoints de tracking deben estar protegidos por validación de origen o tokens de sesión para evitar el "spam de métricas" que podría sesgar los resultados del test.
*   **Idempotencia:** Asegurar que un mismo usuario/sesión no sea asignado a diferentes variantes en un mismo experimento para no contaminar los datos.

---

## 5. Plan de Implementación Paso a Paso

### Fase 1: Modelado de Datos (Semana 1)
1.  Definir el esquema en SQLite:
    *   `experiments`: `id`, `name`, `status` (draft, running, finished), `created_at`.
    *   `variants`: `id`, `experiment_id`, `content_json` (el texto generado por IA), `weight` (peso asignado), `clicks`, `impressions`.
2.  Configurar el ORM con Drizzle para manejar estas entidades.

### Fase 2: Generación de Variantes (Semana 2)
1.  Integrar el motor de IA para que, al solicitar un post, el panel dispare $N$ llamadas (o una llamada con múltiples prompts) para generar variantes (ej. Variante A: Técnico/Ingeniería; Variante B: Ejecutivo/Negocio).
2.  Implementar la interfaz de "Revisión de Borradores" donde el usuario pueda editar las variantes antes de lanzar el test.

### Fase 3: Motor de Distribución y Tracking (Semana 3)
1.  Desarrollar la lógica en Hono para asignar variantes.
2.  Implementar el endpoint de tracking para recibir eventos de interacción.
3.  Crear un worker ligero (usando `Bun.serve` o `setTimeout` controlado) para procesar las métricas y actualizar los pesos (si se opta por Bandit).

### Fase 4: Dashboard de Resultados (Semana 4)
1.  Crear la vista de resultados en el panel utilizando HTML server-side con los datos agregados de SQLite.
2.  Implementar el botón "Publicar Ganador", que tome el contenido de la variante con mejor desempeño y lo envíe a la tabla de contenido definitivo.

---

## 6. Criterios de Éxito (KPIs)

Para determinar si la funcionalidad de A/B testing es efectiva para Comway, mediremos:

1.  **Significancia Estadística:** Capacidad del sistema para alertar cuando un test ha alcanzado un nivel de confianza del 95%.
2.  **Tasa de Conversión de Contenido:** Incremento en el CTR (Click-Through Rate) de los posts de LinkedIn tras implementar la selección basada en tests.
3.  **Eficiencia de Producción:** Reducción del tiempo que el equipo de marketing/comunicación dedica a decidir qué contenido publicar (al tener un ganador claro).
4.  **Latencia de Tracking:** El proceso de registro de interacción no debe añadir más de 50ms de latencia a la experiencia del usuario.

---
**Fin del Informe**

---

## Plan de implementación

¡Buenas! Acá tenés el plan de ejecución detallado. Está diseñado para que un desarrollador (o una IA con acceso al repo) pueda sentarse y empezar a tirar código sin vueltas.

El enfoque es **"Lean & Fast"**: aprovechando que estamos con **Bun + Hono + SQLite**, vamos a mantener todo ultra ligero, sin meter dependencias pesadas que nos rompan el rendimiento del panel.

---

# 🚀 Plan de Implementación: Módulo de Experimentación (A/B Testing)

## 🛠 0. Preparación del Entorno
Primero, hay que instalar las herramientas necesarias para manejar el ORM y las estadísticas.

**Comandos a ejecutar:**
```bash
bun add drizzle-orm @libsql/client
bun add -d drizzle-kit
```
*(Nota: Usamos `@libsql/client` por la compatibilidad nativa de Bun con SQLite).*

---

## 🗄 1. Capa de Datos (Migraciones y Schema)

Necesitamos un esquema que soporte la lógica de "pesos" (para el enfoque Bandit) y que no bloquee el sistema cuando entren muchos clics.

### Archivos a crear:
- `panel/src/db/schema.ts` (Definición de tablas)
- `panel/src/db/migrations/` (Carpeta para los SQL generados por Drizzle)

**Esquema de base de datos (Lógica de Drizzle):**

```typescript
// panel/src/db/schema.ts

import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

// Experimento principal
export const experiments = sqliteTable("experiments", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status").$type<"draft" | "running" | "finished">().default("draft"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

// Variantes del experimento
export const variants = sqliteTable("variants", {
  id: text("id").primaryKey(),
  experimentId: text("experiment_id").references(() => experiments.id),
  contentJson: text("content_json").notNull(), // El post de LinkedIn/Blog generado por IA
  weight: real("weight").default(0.5), // Para Multi-Armed Bandit (0.0 a 1.0)
  impressions: integer("impressions").default(0),
  clicks: integer("clicks").default(0),
});

// Log de interacciones (Tabla separada para evitar locks en la principal)
export const interactionLogs = sqliteTable("interaction_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  variantId: text("variant_id").references(() => variants.id),
  eventType: text("event_type").notNull(), // 'impression' o 'click'
  timestamp: integer("timestamp", { mode: "timestamp" }).notNull(),
});
```

---

## ⚙️ 2. Lógica de Negocio (Core Engine)

### Funciones clave a implementar:

#### A. El Selector de Variante (Algoritmo de Distribución)
Ubicación: `panel/src/lib/experiment-engine.ts`
- **Función `getWinningVariant(experimentId: string)`**: 
    - Debe consultar las variantes de un experimento.
    - Implementar una selección basada en `weight` (probabilidad). Si la Variante A tiene peso 0.7, tiene un 70% de chances de ser devuelta.
    - *Tip para el dev:* Usar `Math.random()` comparado con el acumulado de los pesos.

#### B. El Motor de IA (Generación de Variantes)
Ubicación: `panel/src/lib/ai-generator.ts`
- **Función `generateVariants(prompt: string, count: number)`**:
    - Debe realizar llamadas a la API de IA (OpenAI/Anthropic) con una **temperatura de 0.8 o 1.0** para asegurar que los textos sean distintos entre sí.
    - El prompt debe incluir la instrucción: *"Generá 2 versiones de este post: una técnica para ingenieros y otra ejecutiva para gerentes"*.

---

## 🛣 3. API y Endpoints (Hono)

### Archivos a crear:
- `panel/src/api/index.ts` (Rutas principales)

**Rutas a implementar:**

1.  `POST /api/v1/experiments/generate`: Dispara la creación de un nuevo experimento y la generación de variantes por IA.
2.  `GET /api/v1/experiments/:id/variant`: Devuelve la variante que le toca al usuario según el peso.
3.  `POST /api/v1/track`: **(CRÍTICO)** Endpoint de tracking.
    - Recibe `{ variantId: string, eventType: 'click' | 'impression' }`.
    - **Acción:** Inserta un registro en `interactionLogs`. No actualices `variants.clicks` directamente en el endpoint de tracking para evitar *race conditions* y latencia; hacelo mediante un proceso asíncrono o un worker.

---

## 📊 4. Dashboard de Resultados (Frontend)

### Componentes a crear:
- `panel/src/components/ExperimentChart.tsx`: Usar **Chart.js** para mostrar la comparativa de `clicks / impressions` entre variantes.
- `panel/src/pages/admin/experiments/[id].tsx`: Vista de detalle del experimento.

**Funcionalidad "Publicar Ganador":**
- Un botón que ejecute un `POST /api/v1/experiments/:id/finalize`.
- **Lógica:** Identifica la variante con mayor `CTR` (clicks/impressions), mueve su `contentJson` a la tabla de contenido principal y marca el experimento como `finished`.

---

## 🧪 5. Plan de Pruebas (QA)

Para asegurar que no rompemos nada en el panel de Comway, seguir estos pasos:

1.  **Test de Integridad de Datos:** Crear un experimento manual, asignar pesos (0.5/0.5) y verificar que tras 100 llamadas, la distribución sea aproximadamente igualitaria.
2.  **Test de Stress de Tracking:** Simular 500 `POST` seguidos al endpoint `/track` y verificar que el archivo `interaction_logs.sqlite` crezca correctamente sin bloquear la lectura de las tablas de contenido.
3.  **Test de Variabilidad IA:** Verificar que los contenidos generados por `generateVariants` tengan una diferencia léxica significativa (usar un script simple de comparación de palabras si es necesario).
4.  **Test de "Ganador":** Forzar un experimento con una variante con 100% de clics y verificar que el botón "Publicar Ganador" realmente extraiga ese contenido.

---

**💡 Nota para el desarrollador:** 
Mantené el código limpio y usá estrictamente **TypeScript**. Si el algoritmo de *Multi-Armed Bandit* te resulta muy complejo para la primera versión, empezá con un *Split Testing* simple (50/50) y dejá el Bandit listo para la Fase 2. ¡A darle!
