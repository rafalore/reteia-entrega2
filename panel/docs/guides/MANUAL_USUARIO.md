---
title: Manual De Usuario — Reteia
description: Manual del panel Reteia para usuarios finales: cómo entrar, crear contenido con IA, revisar y publicar, conectar redes sociales y configurar todo sin saber programar.
audience: user
tags: [guides, manual, usuario, reteia]
last_verified: 2026-11-12
status: draft
---

# Manual de usuario — Reteia

> Producto: **Reteia** (plataforma de gestión de redes sociales con IA)
> Destinatarios: usuarios finales, community managers, administradores de marca y equipos de marketing.

> [!TIP]
> ¿Buscás ayuda sobre una función puntual? El índice completo de guías está en [/admin/docs/guides/INDEX.md](/admin/docs/guides/INDEX.md). Y si recién entrás, el panel te ofrece un **recorrido guiado** que se inicia solo la primera vez; podés repetirlo cuando quieras con el botón **Reiniciar recorrido**, al pie del menú lateral.

---

## 1. Primeros pasos

### 1.1 Entrar al panel

Abrí el navegador y andá a la dirección que te haya dado tu administrador:

```text
{PANEL_URL}/admin
```

`{PANEL_URL}` es la dirección pública de tu instalación (por ejemplo `https://panel.tuempresa.com`). En entornos de desarrollo local suele ser `http://localhost:4322`.

### 1.2 Iniciar sesión con 2FA

Reteia pide tres datos para entrar:

1. **Usuario**.
2. **Contraseña**.
3. **Código 2FA**: los 6 dígitos de tu aplicación de autenticación (Google Authenticator, Authy, Bitwarden, etc.).

![Panel de control](../screenshots/dashboard.png)

> La captura muestra el panel ya adentro. La pantalla de login pide los tres datos de arriba; escribí el código apenas lo tengas a la vista, porque vence rápido.

Si el código es correcto, entrás directo al **Panel de control**. Si falla, revisá que la hora de tu celular esté automática: un reloj desfasado es la causa más común de códigos 2FA rechazados.

---

## 2. El menú lateral

Todo el panel se navega desde el menú de la izquierda, organizado en grupos con nombre en criollo:

| Grupo | Para qué sirve |
|---|---|
| **Panel** | La pantalla de inicio: Panel de control. |
| **Plataforma** | Empresas (clientes) y el alta guiada de un cliente nuevo. |
| **Crear** | Todo lo que es producir contenido: Generar, Campañas, Investigar, Generar imagen/video/audio, Reutilizar. |
| **Marketing** | Casos de éxito, mailing y el Centro omnicanal. |
| **Revisar y publicar** | Revisar borradores, Blog, Carga masiva, Publicar en varias redes, Reciclaje, Galería, Compositor, Evaluaciones. |
| **Ver qué pasó** | Calendario, Publicaciones y Notificaciones. |
| **Redes sociales** | Canales conectados, mensajes, escucha social, reseñas, publicidad pagada, competidores, creadores. |
| **Configurar** | Asistentes guiados, Configuración, Módulos, marca, multimedia, seguridad, sitios web. |
| **Operaciones** | Cola de trabajos (qué está corriendo o falló). |
| **Integraciones** | Automatizaciones, CRM, HubSpot, Looker Studio, Salesforce, Slack. |
| **Administrar** | Usuarios, Roles, Facturación, Avisos automáticos, Estadísticas, Ayuda. |
| **Agentes** | Todo lo de agentes de IA: Agentes, Flujos de trabajo, Goals autónomos, Aprobaciones, Monitor, Auditoría. |

Tres cosas útiles:

- **El menú se adapta a vos.** Las entradas se muestran u ocultan según tus permisos y los módulos activados en **Configurar → Módulos**. Si no ves algo que esperabas, es por ahí.
- **Se pliega.** El botón **◀** de la esquina lo deja como barra fina de íconos; tu elección queda guardada en el navegador.
- **Al pie** están **Tema** (claro/oscuro), **Reiniciar recorrido** y **Salir**.

---

## 3. Panel de control

Es la pantalla principal después del login.

![Panel de control](../screenshots/dashboard.png)

- **Resumen del día**: alertas importantes, cuentas desconectadas y el estado de la configuración de IA.
- **¿Qué querés hacer hoy?**: accesos directos a las acciones más comunes (generar contenido, revisar, conectar redes, build & deploy).

---

## 4. Crear contenido con IA

### 4.1 El Centro omnicanal

Ir a **Crear → Generar**. Eso te lleva al **Centro omnicanal** (`/admin/omni`), el lugar donde se crea todo el contenido. Tiene 6 pestañas:

| Pestaña | Qué hace |
|---|---|
| **Seguimiento** | El estado de lo que ya se creó y publicó, con filtros por estado y canal. |
| **Crear** | El formulario para generar contenido nuevo con IA. |
| **Estudio** | Herramientas de contenido más elaborado (carruseles, reels). |
| **Kit de lanzamiento** | Genera un lote completo de piezas para un lanzamiento. |
| **Reutilizar** | Adapta contenido que ya publicaste para volver a usarlo. |
| **Plantillas** | Tus plantillas de contenido guardadas. |

![Centro omnicanal — Crear](../screenshots/omni-crear.png)

### 4.2 Crear un post paso a paso

En la pestaña **Crear**:

1. Contá de qué va el post en el campo **Brief**.
2. Ajustá lo opcional: **Objetivo**, **Tono**, **Audiencia**, **Keywords**, **CTA**, **Link** y el **Nivel de creatividad**.
3. Marcá si querés **Texto**, **Imagen** o ambos, y elegí las **redes** destino (solo aparecen las conectadas).
4. Si querés un hilo para X, indicá la cantidad de posts.
5. Hacé clic en el botón de generar.

El resultado queda guardado como borrador y aparece en **Revisar y publicar → Revisar**. Reteia usa la marca y las instrucciones maestras que cargaste en la configuración para que el texto suene a tu empresa.

> [!NOTE]
> La captura `generate.png` que usaban versiones anteriores de este manual está desactualizada (muestra el menú viejo). Queda pendiente recapturarla; la pantalla actual es la del Centro omnicanal de arriba.

### 4.3 Generar imágenes, videos y audio

En **Crear** también están **Generar imagen**, **Generar video** y **Audio**. Antes de usarlos conviene cargar los proveedores de IA:

- **Configurar → Multimedia → Imágenes** (`/admin/image-configs`): proveedor, modelo, prompt maestro de imagen y formato por defecto.
- **Configurar → Multimedia → Configuración de video** (`/admin/video-configs`).
- **Configurar → Multimedia → Configuración de audio** (`/admin/audio-configs`).

![Configuración de imágenes](../screenshots/image-configs.png)

![Configuración de video](../screenshots/video-configs.png)

![Configuración de audio](../screenshots/audio-configs.png)

---

## 5. Revisar y publicar

Antes de salir a las redes, todo contenido pasa por **Revisar y publicar → Revisar** (`/admin/review`), el espacio de trabajo colaborativo.

![Revisar](../screenshots/review.png)

Desde ahí podés:

- Ver los borradores pendientes y abrirlos para editarlos.
- Dejar comentarios y pedir cambios.
- **Aprobar** o **rechazar**.
- Aprobar los pasos que prepararon los agentes de IA (ver [Agentes de IA](#7-agentes-de-ia)).
- Mandar a publicación lo aprobado, con fecha y hora programadas.

Para ver todo lo programado y lo ya publicado, andá a **Ver qué pasó → Calendario** o **Publicaciones**.

---

## 6. Redes sociales

El grupo **Redes sociales** reúne todo lo que pasa en tus cuentas:

- **Canales** (`/admin/community`): las cuentas conectadas de cada red y su estado.
- **Mensajes**: la bandeja de mensajes y comentarios entrantes, para responder desde el panel.
- **Escucha social**: menciones y búsquedas que sigue el panel.
- **Reseñas** y **Fuentes RSS**.
- **Publicidad**: cuentas, campañas, conjuntos, audiencias, creativos, métricas y cola de publicidad pagada.
- **Competidores** y **Creadores**: seguimiento de la competencia y de influencers.

![Canales](../screenshots/community.png)

> Los mensajes también pueden derivarse a un agente conversacional externo (SgChat) si tu instalación lo tiene activado; en ese caso la respuesta automática la maneja ese sistema.

---

## 7. Agentes de IA

El grupo **Agentes** delega trabajo repetitivo a la IA: investigar, redactar y ejecutar pasos solos. **La publicación real siempre frena a esperar tu aprobación.**

> [!IMPORTANT]
> El módulo viene **apagado de fábrica**. Para usarlo, activá los agentes en **Configurar → Módulos** (`/admin/modules`).

Las secciones del grupo:

- **Agentes** y **Flujos de trabajo**: qué agentes existen y las cadenas de pasos que ejecutan.
- **Goals autónomos** (`/admin/agentic`): le encargás una tarea a un agente (por ejemplo, "generar 4 posts por semana durante un mes"). El agente te hace preguntas si le falta contexto y, antes de ejecutar, te muestra el plan paso a paso para revisarlo.
- **Aprobaciones** (`/admin/agentic/approvals`): la bandeja de todo lo que el agente frenó a esperarte. Aprobás, rechazás con un motivo (la IA aprende de la decisión) o editás a mano.
- **Monitor de agentes** y **Auditoría de agentes**: qué están haciendo y qué hicieron.

Los goals se pueden despertar solos con **disparadores** (agenda, mensaje entrante, fuente RSS o webhook), cada uno con su nivel de autonomía. En todos los niveles, publicar pasa por un humano. Para el detalle completo, leé la guía [AGENTIC_RUNTIME](AGENTIC_RUNTIME.md).

---

## 8. Configuración

### 8.1 El hub de configuración

Todo lo configurable vive en **Configurar → Configuración** (`/admin/settings-panel`): un panel de control con tarjetas agrupadas en carpetas.

![Hub de configuración](../screenshots/settings-panel-hub.png)

- Las carpetas son: **Inteligencia artificial**, **Canales y publicación**, **Marca y multimedia**, **Email y marketing**, **Usuarios y sistema**, **Seguridad y cumplimiento** y **Asistentes**.
- Cada tarjeta resume el estado de su área (configurado, pendiente o con error) y te lleva a la pantalla para completarla.
- Arriba hay un **buscador de ajustes**: escribí lo que buscás (por ejemplo "SMTP") y el filtro te muestra las tarjetas que lo mencionan.
- Más abajo están los **interruptores de integraciones**, para activar o pausar cada una.

### 8.2 Activar funciones: Configurar → Módulos

El panel trae muchas funciones **apagadas de fábrica** para no abrumar. En **Configurar → Módulos** (`/admin/modules`) las activás o desactivás con un interruptor cada una: agentes, observabilidad, evaluaciones, escucha social, publicidad, y un largo etcétera. Al activar un módulo, su entrada correspondiente aparece en el menú.

### 8.3 Asistentes guiados

En **Configurar → Asistentes guiados** (`/admin/wizards`) hay decenas de asistentes paso a paso para configurar cada cosa sin errores: conectar cada red social, cargar la marca, configurar el email, y más. Dos grupos conviene conocer de entrada:

- **Funciones avanzadas de IA** (asistente `ia-sota`): activa de a una las funciones opt-in de IA (búsqueda híbrida, grafo de conocimiento, evaluaciones, observabilidad, entre otras), cada una con su guía.
- **Los 10 asistentes de cobertura completa**, que recorren el panel por tema:

| Asistente | Para qué sirve |
|---|---|
| **Equipo, accesos y cumplimiento** | Usuarios, roles, seguridad y privacidad de datos. |
| **Contenido avanzado** | Campañas, RSS, tests A/B, enlaces con seguimiento, Link in Bio, carga masiva. |
| **Audiencia e interacción** | Bandeja unificada, escucha social, competencia, embajadores, influencers. |
| **Multimedia con IA** | Proveedores de imágenes, video y audio, y las funciones que los usan. |
| **Analítica y reportes** | Analítica con objetivos, alertas, exportación y reportes narrativos. |
| **Base de conocimiento** | Enseñarle a la IA quién es tu empresa con fuentes web, archivos y FAQs. |
| **Acceso API para otros sistemas** | Qué es una clave API y dónde gestionarla, explicado en criollo. |
| **Marca blanca** | Revender el panel con tu nombre, colores y logo. |
| **Modo agentes autónomos** | Dejar que la IA ejecute cadenas de pasos con tope de presupuesto y tu aprobación. |
| **Configuración de la app** | URL del panel, casilla de notificaciones y Ollama local. |

### 8.4 Marca y branding

En **Configurar → Marca → Marca** (`/admin/brand`) cargás logo, colores, tipografías y los prompts maestros de texto e imagen. Con eso, todo lo que genera la IA respeta la identidad de tu empresa.

![Marca](../screenshots/brand.png)

---

## 9. Administración

### 9.1 Usuarios y roles

En **Administrar → Usuarios** (`/admin/users`) el administrador crea usuarios, asigna roles, habilita o deshabilita cuentas y restablece el 2FA.

![Usuarios](../screenshots/users.png)

Los roles y sus permisos finos se administran en **Administrar → Roles** (`/admin/roles`). No hay pantalla de licencias: ese sistema fue eliminado del panel.

### 9.2 Avisos automáticos, facturación y más

- **Administrar → Avisos automáticos** (`/admin/webhooks`): URLs a las que el panel avisa cuando pasa algo (publicación lista, generación terminada, etc.).
- **Administrar → Facturación** y **Créditos**: consumo y saldos de los proveedores de IA.
- **Administrar → Estadísticas** (`/admin/analytics`): KPIs y reportes.

---

## 10. Ayuda y documentación

- **Administrar → Ayuda** (`/admin/help`): guías rápidas, tutoriales y checklists.
- **Ayuda → Documentación** (`/admin/docs`): el índice completo de guías, con buscador.

![Ayuda](../screenshots/help.png)

Desde el pie del menú lateral también podés **Reiniciar recorrido** para volver a ver la visita guiada.

---

## 11. Buenas prácticas

1. **Configurar primero la marca**: antes de generar contenido, cargá logo, colores y prompts maestros.
2. **Conectar redes con los asistentes guiados**: evitan errores de credenciales.
3. **Revisar siempre antes de publicar**: la IA acelera, pero la aprobación humana mantiene la calidad.
4. **Activar solo los módulos que uses**: el panel se vuelve más simple y rápido.
5. **Mirar el Resumen del día**: las alertas de cuentas desconectadas conviene atenderlas pronto.

---

## 12. Solución de problemas comunes

| Síntoma | Posible causa | Solución |
|---------|---------------|----------|
| "Login fallido" con contraseña correcta | Código 2FA desfasado | Poné la hora de tu celular en automático y probá de nuevo. |
| No aparece una entrada del menú | Módulo apagado o falta de permiso | Revisá **Configurar → Módulos** y pedí el permiso al administrador. |
| No genera imágenes | Proveedor de imagen sin configurar | Andá a **Configurar → Multimedia → Imágenes** y cargá la API key. |
| El panel no carga | Proceso detenido | Avisale al administrador de la instalación. |
| "La licencia expiró" (panel viejo) | Ese sistema ya no existe | Actualizá el panel; ya no hay licencia que reactivar. |

---

## 13. Anexo: capturas oficiales del sistema

Las capturas de este manual se generan automáticamente desde el panel en ejecución con el script `scripts/capture-help-screenshots.ts` (comando: `bun run capture-help-screenshots`) y viven en `panel/docs/screenshots/`.

| Archivo | Pantalla |
|---------|----------|
| `dashboard.png` | Panel de control |
| `omni-crear.png` | Centro omnicanal, pestaña Crear |
| `review.png` | Revisar y aprobar |
| `community.png` | Canales (Redes sociales) |
| `settings-panel-hub.png` | Hub de configuración |
| `brand.png` | Configuración de marca |
| `users.png` | Administración de usuarios |
| `image-configs.png` | Configuración de IA de imágenes |
| `video-configs.png` | Configuración de IA de video |
| `audio-configs.png` | Configuración de IA de audio |
| `help.png` | Centro de ayuda |
| `generate.png` | **Desactualizada** (menú pre-CW-186); recaptura pendiente |

---

*Documentación mantenida por el equipo de Reteia. Para actualizaciones, consultar el repositorio y la skill `SKILL-reteia-docs.md`.*
