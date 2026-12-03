# Investigación #8: Implementar analytics de LinkedIn

**Objetivo:** Traer metricas de posts

---

## Informe SOTA

Este informe técnico ha sido diseñado específicamente para el equipo de ingeniería de **Comway SRL**, considerando nuestro stack tecnológico actual (**Bun, Hono, SQLite**) y nuestro enfoque de soluciones basadas en datos reales, evitando el "hype" y centrándonos en la implementación técnica viable.

---

# Informe Técnico: Implementación de Analytics de LinkedIn para Panel de Gestión de Contenidos

**Fecha:** 22 de mayo de 2024  
**Proyecto:** Panel de Administración Comway (Content Engine)  
**Objetivo:** Extracción de métricas de posts de LinkedIn para evaluación de performance de contenido generado por IA.

---

## 1. Resumen Ejecutivo

Para que el panel de Comway sea realmente efectivo en la generación de contenido con IA, no basta con publicar; necesitamos un **bucle de retroalimentación (feedback loop)**. El objetivo es extraer métricas de engagement (impresiones, clics, reacciones, comentarios) de los posts publicados desde nuestro panel para que la IA pueda "aprender" qué temas o tonos funcionan mejor en nuestro nicho (Telco, IA, IoT).

El desafío principal radica en que la API de LinkedIn es restrictiva y requiere una validación de aplicación formal para acceder a datos de analítica de organización.

## 2. Análisis del Estado del Arte (SOTA)

Actualmente, existen tres caminos para obtener estos datos:

### A. LinkedIn Marketing Developer Platform (Vía Oficial API)
Es el estándar de la industria. Utiliza OAuth 2.0 y permite acceder al endpoint `organizationalEntityShareAnalytics`.
*   **Pros:** Datos oficiales, máxima estabilidad, cumplimiento legal (GDPR/Ley de Protección de Datos).
*   **Contras:** Proceso de revisión de la aplicación por parte de LinkedIn puede demorar semanas; requiere una cuenta de LinkedIn Page (no perfil personal).

### B. Scraping de Navegador (Headless Browsers)
Uso de herramientas como Playwright o Puppeteer para simular una sesión de usuario y extraer datos visualmente.
*   **Pros:** No requiere aprobación de API; permite obtener datos incluso de perfiles personales.
*   **Contras:** **Altamente desaconsejado para Comway.** LinkedIn tiene sistemas anti-scraping muy agresivos. Riesgo de baneo de la cuenta corporativa y alta fragilidad (si LinkedIn cambia el diseño del DOM, el sistema rompe).

### C. Herramientas de Terceros (Middlewares de Datos)
Uso de servicios como *RapidAPI* o *Proxycurl* que ya han resuelto el problema del scraping o tienen permisos de API.
*   **Pros:** Implementación inmediata; menos mantenimiento de infraestructura.
*   **Contras:** Costo recurrente por consulta; dependencia de un tercero; latencia adicional.

---

## 3. Stack Tecnológico Recomendado (Optimizado para Comway)

Dado que nuestro stack es **Bun + Hono + SQLite**, la arquitectura debe ser ligera y asíncrona para no bloquear el hilo principal de Hono.

*   **Autenticación:** `jose` o `lucia-auth` (para manejar los tokens OAuth 2.0 de LinkedIn).
*   **Cliente de API:** `fetch` nativo de Bun (es extremadamente rápido y eficiente para peticiones I/O).
*   **Gestión de Tareas (Background Jobs):** Como SQLite no es ideal para colas complejas, utilizaremos un patrón de **"Polling con Timestamp"**.
    *   Crearemos una tabla `linkedin_analytics_cache` en SQLite para guardar los resultados y no saturar la API de LinkedIn con peticiones repetitivas.
*   **Librería de Tipado:** `zod` para validar la respuesta de la API de LinkedIn antes de persistirla en SQLite, garantizando que la IA reciba datos estructurados y limpios.

---

## 4. Mejores Prácticas: Seguridad y Escalabilidad

1.  **Seguridad (OAuth 2.0):** Nunca guardar el `access_token` de forma persistente sin cifrar si el panel es accesible remotamente. Implementar el flujo de *Refresh Token* para que el panel pueda actualizar las métricas sin que el usuario tenga que loguearse cada vez.
2.  **Rate Limiting:** LinkedIn tiene límites estrictos de peticiones por día. Debemos implementar un sistema de **Exponential Backoff** en nuestro backend con Hono para manejar errores `429 Too Many Requests`.
3.  **Escalabilidad:** Aunque hoy usamos SQLite, el diseño de la tabla de métricas debe estar normalizado para que, si en el futuro Comway escala a un volumen masivo de contenido, la migración a PostgreSQL sea transparente.
4.  **Idempotencia:** Las tareas de actualización de métricas deben ser idempotentes; si una tarea se ejecuta dos veces por error, no debe duplicar los datos en SQLite.

---

## 5. Plan de Implementación Paso a Paso

### Fase 1: Configuración de Credenciales (Semana 1)
1.  Crear una App en el [LinkedIn Developer Portal](https://developer.linkedin.com/).
2.  Solicitar permisos `r_organization_social_ads` y `r_organization_social_content`.
3.  Configurar los Redirect URIs en la app para que apunten a nuestro endpoint de Hono (ej: `/api/auth/linkedin/callback`).

### Fase 2: Desarrollo del Core de Autenticación (Semana 1-2)
1.  Implementar el flujo OAuth en Hono.
2.  Crear el endpoint de "Conectar LinkedIn" en el panel de administración.
3.  Almacenar el `refresh_token` en SQLite vinculado al usuario administrador.

### Fase 3: Motor de Sincronización (Semana 2-3)
1.  Crear un comando de Bun (`bun run sync:linkedin`) que se ejecute mediante un cron job.
2.  El script debe:
    *   Buscar posts publicados en el panel que aún no tengan métricas registradas.
    *   Consultar la API de LinkedIn.
    *   Validar la respuesta con `zod`.
    *   Guardar en la tabla `post_metrics`.

### Fase 4: Visualización y Feedback Loop (Semana 3)
1.  Crear un componente de servidor (Server-side HTML con HTMX o similar) para mostrar la tabla de rendimiento en el panel.
2.  **Integración IA:** Pasar los datos de `engagement_rate` como contexto al modelo de IA para que, al generar el próximo post, el prompt sea: *"El último post sobre IoT tuvo un engagement de 4.5%, usa un tono similar"*.

---

## 6. Criterios de Éxito

Para considerar esta funcionalidad como "Completada y Exitosa", debemos cumplir con:

*   **Integridad de Datos:** El 100% de los posts publicados desde el panel deben tener un registro de métricas en SQLite en menos de 24hs de su publicación.
*   **Performance:** El tiempo de respuesta del panel al cargar el dashboard de métricas debe ser inferior a 300ms (usando datos cacheados en SQLite).
*   **Utilidad de IA:** El modelo de IA debe ser capaz de identificar correctamente si un post tuvo un rendimiento "Alto", "Medio" o "Bajo" basado en los datos extraídos.
*   **Estabilidad:** Cero bloqueos de cuenta de LinkedIn por prácticas de scraping o exceso de peticiones.

---
**Preparado por:** Ingeniería de Software - Comway SRL.

---

## Plan de implementación


