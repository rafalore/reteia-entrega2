# Investigación #6: Implementar analytics de LinkedIn

**Objetivo:** Traer metricas de posts

---

## Informe SOTA

Este informe técnico ha sido diseñado específicamente para el equipo de ingeniería de **Comway SRL**, considerando nuestro stack tecnológico actual (**Bun + Hono + SQLite**) y nuestro enfoque de soluciones basadas en datos y eficiencia.

---

# Informe Técnico: Implementación de Analytics de LinkedIn para Panel de Gestión de Contenidos

**Fecha:** 24 de mayo de 2024  
**Asunto:** Integración de métricas de rendimiento de posts (LinkedIn)  
**Preparado para:** Equipo de Desarrollo Comway  

---

## 1. Resumen Ejecutivo
El objetivo es integrar en nuestro panel de administración la capacidad de visualizar el rendimiento de los contenidos publicados en LinkedIn. No buscamos solo "ver likes", sino obtener métricas accionables (impresiones, clics, engagement rate) que permitan alimentar nuestros modelos de IA para optimizar la generación de futuros posts. La implementación se centrará en la extracción de datos mediante la **LinkedIn Marketing Solutions API**, integrando los resultados en nuestra base de datos SQLite para análisis históricos y comparativos.

## 2. Estado del Arte (SOTA): Metodologías y Enfoques

Actualmente, existen tres caminos principales para obtener métricas de LinkedIn:

### A. LinkedIn Marketing Solutions API (Enfoque Oficial/SOTA)
Es el estándar de la industria. Se accede a través de la consola de desarrolladores de LinkedIn.
*   **Pros:** Datos oficiales, precisos y con acceso a métricas profundas (impresiones, clics, interacciones por post). Es la única vía escalable y legal para una empresa profesional.
*   **Contras:** Proceso de aprobación de la App por parte de LinkedIn (puede demorar) y requiere gestión de tokens OAuth 2.0.

### B. Web Scraping (Enfoque No Recomendado)
Uso de herramientas como Puppeteer o Playwright para "leer" la pantalla del usuario.
*   **Pros:** No requiere aprobación de APIs.
*   **Contras:** **Altamente riesgoso.** LinkedIn tiene sistemas de detección de bots muy agresivos. Puede resultar en el baneo de la cuenta corporativa de Comway. Es frágil ante cualquier cambio de diseño de la web.

### C. Integración vía Terceros (SaaS como Buffer/Hootsuite)
Uso de APIs de plataformas de gestión de redes sociales.
*   **Pros:** Implementación rápida.
*   **Contras:** Costo recurrente y añade un intermediario innecesario a nuestro stack de ingeniería.

**Decisión Técnica:** Se procederá con el **Enfoque A (API Oficial)** para garantizar la integridad de la marca Comway y la escalabilidad del panel.

## 3. Stack Tecnológico Recomendado (Adaptado a Comway)

Dado que trabajamos con **Bun + Hono + SQLite**, la arquitectura debe ser ligera y asíncrona.

*   **Autenticación:** `OAuth 2.0` (necesario para manejar los *access tokens* de los usuarios que gestionan el panel).
*   **Cliente HTTP:** `fetch` nativo de Bun (es extremadamente rápido y compatible con el estándar de TypeScript).
*   **Gestión de Tareas (Background Jobs):** Como SQLite no es ideal para procesos largos y Bun es single-threaded, se recomienda un patrón de **Worker/Queue**. Podemos usar un simple sistema de tablas en SQLite para marcar "tareas pendientes de sincronización" y procesarlas con un proceso `bun run worker.ts` separado.
*   **Modelado de Datos (SQLite):**
    *   `linkedin_posts`: ID, linkedin_post_id, content_hash, publish_date.
    *   `linkedin_metrics`: post_id, impressions, clicks, engagements, share_count, timestamp.

## 4. Mejores Prácticas y Seguridad

*   **Seguridad de Tokens:** Los `access_tokens` y `refresh_tokens` **nunca** deben quedar expuestos en el cliente (HTML). La lógica de fetching debe residir estrictamente en el backend (Hono).
*   **Rate Limiting:** LinkedIn tiene límites estrictos de peticiones. Debemos implementar un sistema de *backoff* (reintentos con espera) para no ser bloqueados.
*   **Escalabilidad en SQLite:** Aunque SQLite es excelente para nuestro volumen actual, debemos asegurar que las consultas de agregación (ej: "promedio de clicks por mes") se hagan sobre tablas de métricas pre-calculadas (tablas de agregación) para no sobrecargar el archivo de base de datos durante la navegación.
*   **Idempotencia:** Al sincronizar datos, debemos asegurar que si una tarea se ejecuta dos veces, no duplique las métricas en SQLite.

## 5. Plan de Implementación Paso a Paso

### Fase 1: Configuración de Infraestructura (Semana 1)
1.  Crear App en [LinkedIn Developers](https://www.linkedin.com/developers/).
2.  Solicitar permisos de `r_organization_social_content_analytics` y `r_liteprofile`.
3.  Configurar las URLs de redirección en la consola de LinkedIn apuntando a nuestro endpoint de Hono (`/api/auth/linkedin/callback`).

### Fase 2: Desarrollo del Core de Datos (Semana 2)
1.  **Implementar flujo OAuth2 en Hono:** Manejo de intercambio de `code` por `access_token`.
2.  **Crear el Worker de Sincronización:** Un script en Bun que recorra los posts publicados en el panel y consulte la API de LinkedIn buscando métricas actualizadas.
3.  **Esquema de DB:** Implementar las tablas en SQLite para persistir las métricas.

### Fase 3: Visualización y Frontend (Semana 3)
1.  **API de métricas:** Crear endpoints en Hono que devuelvan los datos de SQLite en formato JSON.
2.  **UI en el Panel:** Implementar componentes de visualización (gráficos simples de líneas para impresiones/clics) usando la capacidad de renderizado de servidor de nuestro stack para mantener la velocidad.

### Fase 4: Integración con IA (Semana 4)
1.  **Feedback Loop:** Pasar las métricas (ej: "este post tuvo bajo engagement pero muchas impresiones") al motor de IA del panel para que, al redactar el próximo post, el prompt incluya: *"Basado en datos previos, el tono X funcionó mejor que el tono Y"*.

## 6. Criterios de Éxito (KPIs del Proyecto)

*   **Precisión de Datos:** Diferencia < 1% entre las métricas del panel y las métricas reales en LinkedIn.
*   **Latencia de Carga:** El panel de administración debe cargar las métricas históricas en menos de 500ms.
*   **Utilidad de IA:** Reducción en el tiempo de edición de borradores gracias a las recomendaciones basadas en datos.
*   **Estabilidad:** Cero errores de "Token Expired" sin resolución automática mediante *refresh tokens*.

---
**Comway SRL**  
*Conectamos lo que importa. Pensamos lo que viene.*

---

## Plan de implementación

Este es el plan de implementación detallado para el equipo de desarrollo de **Comway SRL**. El objetivo es pasar del informe técnico a un código ejecutable, respetando nuestro stack: **Bun + Hono + SQLite**.

---

# 🚀 Plan de Implementación: LinkedIn Analytics Integration

**Objetivo:** Implementar la ingesta de métricas de LinkedIn para alimentar nuestro motor de IA y el panel de gestión.
**Stack:** Bun (Runtime), Hono (Framework), SQLite (DB), TypeScript (Lenguaje).

---

## 1. Dependencias a instalar
Ejecutá lo siguiente en la raíz del proyecto para preparar el entorno:

```bash
bun add hono @lucia-auth/adapter-sqlite # Si usás Lucia para sesiones
bun add jose # Para manejo de JWT/Tokens
bun add drizzle-orm sqlite3 # Recomendado para manejo de esquema y migraciones
bun add -d @types/node
```

---

## 2. Estructura de Archivos y Rutas
Debés crear o modificar los siguientes archivos siguiendo esta estructura:

### A. Capa de Datos (Database)
- `panel/src/db/schema.ts`: Definición de tablas (Drizzle/SQL).
- `panel/src/db/client.ts`: Instancia de la conexión a SQLite.

### B. Capa de Lógica y Background (Worker)
- `panel/src/workers/linkedin-sync.ts`: Script independiente para el proceso de sincronización.
- `panel/src/services/linkedin-api.ts`: Cliente especializado para la API de LinkedIn (fetcher).

### C. Capa de API (Backend - Hono)
- `panel/src/routes/auth-linkedin.ts`: Endpoints para el flujo OAuth2.
- `panel/src/routes/analytics.ts`: Endpoints para servir los datos al frontend.

### D. Capa de Frontend (UI)
- `panel/src/components/analytics/LinkedInChart.tsx`: Componente de visualización.

---

## 3. Implementación Detallada

### 3.1. Migraciones de Base de Datos
Ejecutá este esquema en tu motor de SQLite para asegurar la integridad y evitar duplicados (idempotencia).

```sql
-- Tabla de posts para vincular con el contenido del panel
CREATE TABLE IF NOT EXISTS linkedin_posts (
    id TEXT PRIMARY KEY, -- LinkedIn Post ID
    content_hash TEXT NOT NULL,
    publish_date DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Tabla de métricas (histórica)
CREATE TABLE IF NOT EXISTS linkedin_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id TEXT NOT NULL,
    impressions INTEGER DEFAULT 0,
    clicks INTEGER DEFAULT 0,
    engagements INTEGER DEFAULT 0,
    share_count INTEGER DEFAULT 0,
    captured_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES linkedin_posts(id)
);

-- Índice para velocidad de lectura en el panel
CREATE INDEX IF NOT EXISTS idx_metrics_post ON linkedin_metrics(post_id);
```

### 3.2. Endpoints de API (Hono)

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/auth/linkedin/login` | Redirige al usuario al flujo de OAuth2 de LinkedIn. |
| `GET` | `/api/auth/linkedin/callback` | Recibe el `code`, lo intercambia por `access_token` y guarda en DB. |
| `GET` | `/api/analytics/linkedin/summary` | Devuelve agregados (total clicks/impresiones) para gráficos rápidos. |
| `GET` | `/api/analytics/linkedin/posts` | Devuelve el desglose de métricas por post. |

### 3.3. El Worker de Sincronización (El "Corazón")
El archivo `linkedin-sync.ts` debe funcionar como un proceso separado para no bloquear el servidor web.

**Lógica de la función principal `syncLinkedInMetrics()`:**
1. Consultar `linkedin_posts` donde no haya métricas de hoy.
2. Por cada post, llamar a `GET https://api.linkedin.com/v2/organizationalEntityShareAnalytics`.
3. **Importante:** Implementar un `try/catch` con un `sleep()` de 500ms entre peticiones para respetar el *Rate Limit*.
4. Usar `INSERT OR REPLACE` o verificar existencia antes de insertar para cumplir con la **idempotencia**.

---

## 4. Pasos de Prueba (Testing)

### Test de Autenticación (Manual)
1. Iniciar el servidor de desarrollo.
2. Acceder al endpoint de login.
3. Verificar que la redirección a LinkedIn sea correcta y que, tras aceptar, el `access_token` se guarde en la base de datos (no en el cliente).

### Test de Integridad de Datos (Unitario)
1. Ejecutar el worker manualmente: `bun run src/workers/linkedin-sync.ts`.
2. Verificar en SQLite que los valores de `impressions` y `clicks` coincidan con los de la consola de LinkedIn Developer.
3. Intentar ejecutar el worker dos veces seguidas y verificar que no se dupliquen las filas en `linkedin_metrics`.

### Test de Rendimiento (Performance)
1. Cargar la ruta `/api/analytics/linkedin/summary` con 100 registros de métricas.
2. **Criterio de éxito:** El tiempo de respuesta debe ser `< 500ms`.

---

## 5. Integración con IA (Próximo Paso)
Una vez que los datos estén en `linkedin_metrics`, el desarrollador deberá exponer un nuevo endpoint:
- `POST /api/ai/optimize-post`: Este endpoint recibirá el borrador del post y consultará en SQLite los promedios de `engagement_rate` de los últimos 5 posts exitosos para ajustar el *System Prompt* de la IA.

---
**Nota para el desarrollador:** 
*No te olvides de manejar los `refresh_tokens`. Si el `access_token` expira, el worker debe ser capaz de renovarlo automáticamente usando el `refresh_token` antes de fallar.*
