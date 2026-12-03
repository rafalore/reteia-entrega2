# Investigación #10: Implementar notificaciones por email

**Objetivo:** Avisar cuando termina una generacion

---

## Informe SOTA

### 1. Resumen ejecutivo
El estado del arte en sistemas de notificación de eventos asíncronos ha evolucionado de simples envíos directos de SMTP a arquitecturas basadas en **Event-Driven Design**. Para un panel de administración que gestiona procesos de IA (tareas pesadas y de larga duración), el envío de emails no debe ser parte del ciclo de vida de la petición HTTP (request-response), sino un efecto secundario disparado por un evento de finalización de tarea.

### 2. Opciones y metodologías (SOTA)

| Metodología | Descripción | Pros | Contras |
| :--- | :--- | :--- | :--- |
| **Direct SMTP** | El servidor envía el email directamente mediante un cliente SMTP. | Simple, sin dependencias externas. | Lento (bloqueante), riesgo de caer en SPAM, difícil de escalar. |
| **Transactional Email APIs** | Uso de servicios como Resend, SendGrid o AWS SES vía HTTP/SDK. | Alta entregabilidad, analíticas, gestión de reintentos, no bloqueante. | Dependencia de terceros, costo por volumen. |
| **Job Queues / Workers** | Se guarda la tarea de envío en una cola (Redis/SQLite) y un proceso separado la ejecuta. | Máxima resiliencia, desacople total del servidor web. | Mayor complejidad de infraestructura. |

### 3. Herramientas recomendadas para el stack Comway
Dado que usamos **Bun + Hono + SQLite**, la opción más eficiente y moderna es:
*   **Proveedor:** **Resend** (Es el estándar actual para DX - Developer Experience, excelente soporte para TS y API moderna).
*   **Librería:** `resend` (SDK oficial).
*   **Gestión de tareas:** Para mantener la simplicidad en SQLite, utilizaremos un patrón de **"Outbox Pattern"** o una tabla de `jobs` en SQLite para asegurar que, si el servidor se cae justo cuando la IA termina, el email se envíe al reiniciar.

### 4. Mejores prácticas y seguridad
*   **Decoupling:** La función que genera contenido con IA no debe saber que existe el email. Debe simplemente emitir un evento o insertar una fila en una tabla `email_queue`.
*   **Templates:** No usar strings de HTML en el código. Usar plantillas con variables para mantener el diseño corporativo de Comway.
*   **Seguridad:** Las API Keys de Resend deben estar en `.env` (nunca en el repo).
*   **Rate Limiting:** Evitar el envío masivo de emails en milisegundos para no ser marcado como spam.

### 5. Criterios de éxito
*   **Latencia de la UI:** El usuario debe ver "Generación completada" inmediatamente, sin esperar el handshake del servidor de email.
*   **Entregabilidad:** El email debe llegar a la bandeja de entrada (no a Spam).
*   **Trazabilidad:** Poder ver en el panel si el email fue enviado con éxito o falló.

---

---

## Plan de implementación

### 1. Archivos a crear o modificar
*   `panel/src/db/schema.ts`: Agregar tabla para la cola de notificaciones.
*   `panel/src/lib/email.ts`: Cliente de Resend y lógica de envío.
*   `panel/src/lib/queue.ts`: Lógica para encolar y procesar tareas de fondo.
*   `panel/src/routes/api/generate.ts`: Modificar para disparar el evento al finalizar.
*   `panel/src/worker.ts`: Script independiente para procesar la cola de emails.

### 2. Funciones y claves a implementar
*   `sendGenerationEmail(userId: string, contentId: string)`: Función principal que formatea el template y dispara el envío.
*   `processEmailQueue()`: Función que recorre la tabla `email_queue` y ejecuta los envíos.
*   **Ruta API:** `POST /api/generate` -> Al terminar el proceso de IA -> `db.insert(email_queue).values({ type: 'GENERATION_COMPLETE', payload: { contentId } })`.

### 3. Migraciones de base de datos
Se debe crear una tabla para asegurar la persistencia de la notificación:

```sql
CREATE TABLE IF NOT EXISTS email_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    template_type TEXT NOT NULL, -- 'GENERATION_COMPLETE'
    payload TEXT NOT NULL,        -- JSON con IDs de contenido
    status TEXT DEFAULT 'pending', -- 'pending', 'ent', 'failed'
    retry_count INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 4. Dependencias a instalar
Ejecutar en la raíz de `panel/`:

```bash
bun add resend
bun add -d @types/node
```

### 5. Pasos de prueba
1.  **Prueba de Integración de DB:** Insertar manualmente una fila en `email_queue` y correr el worker para verificar que el registro pase a `sent`.
2.  **Prueba de Flujo Completo:** 
    *   Trigger de generación de contenido vía API.
    *   Verificar que la respuesta HTTP sea inmediata (202 Accepted o 200 OK).
    *   Verificar en la base de datos que se creó el registro en `email_queue`.
    *   Revisar la bandeja de entrada del email configurado.
3.  **Prueba de Error:** Simular caída de internet/API de Resend y verificar que el `retry_count` aumente en la base de datos.
