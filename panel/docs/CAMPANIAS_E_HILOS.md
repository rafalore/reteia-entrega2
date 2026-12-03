---
title: Campañas Editoriales E Hilos
description: Este documento describe cómo usar las nuevas funcionalidades de campañas editoriales, generación de posts relacionados, hilos/threads automáticos y protección…
audience: internal
tags: [campanias, hilos, campanas, editoriales]
last_verified: 2026-09-04
status: draft
---
# Campañas editoriales e hilos

Este documento describe cómo usar las nuevas funcionalidades de campañas editoriales, generación de posts relacionados, hilos/threads automáticos y protección anti-repetición en el Panel IA.

## Índice

1. [Crear una campaña editorial](#crear-una-campaña-editorial)
2. [Generar posts relacionados](#generar-posts-relacionados)
3. [Crear hilos](#crear-hilos)
4. [Protección anti-repetición](#protección-anti-repetición)
5. [Calendario social con campañas](#calendario-social-con-campañas)
6. [Prompts maestros](#prompts-maestros)
7. [Memoria por campaña](#memoria-por-campaña)

---

## Crear una campaña editorial

Una campaña editorial agrupa varios posts bajo una narrativa común. Cada campaña tiene:

- **Nombre** y **descripción**
- **Objetivo** (awareness, consideración, conversión)
- **Público objetivo**
- **Keywords**
- **Cantidad de posts deseados** (por defecto 5)
- **Estado**: activa, pausada, completada o archivada

### Pasos

1. Andá a **Crear → Campañas** en el menú lateral.
2. Hacé clic en **Nueva campaña**.
3. Completá los campos obligatorios y opcionales.
4. Guardá la campaña.

### Desde el formulario de generación

También podés crear una campaña rápida sin salir de **Generar contenido**:

1. Escribí el tema del post.
2. En la sección **Vincular a campaña**, seleccioná una campaña existente o desplegá **Crear campaña rápida**.
3. Completá el nombre y datos básicos de la campaña.
4. Generá el contenido. El borrador quedará vinculado a la campaña.

---

## Generar posts relacionados

### Desde el detalle de una campaña

1. Abrí una campaña desde **Crear → Campañas**.
2. En la sección **Generar siguiente post**, elegí el modelo de IA.
3. Hacé clic en **Generar post N de M**.
4. El sistema generará el siguiente post de la secuencia usando los anteriores como contexto.

### Plan editorial automático

La IA construye una secuencia progresiva:

1. **Problema**: el dolor del público objetivo.
2. **Solución**: el enfoque de la empresa.
3. **Caso práctico**: ejemplo o aplicación real.
4. **Datos / tendencia**: benchmarks o estadísticas.
5. **CTA**: llamado a la acción.

Si la campaña tiene más de 5 posts, el plan se adapta manteniendo la progresión lógica.

---

## Crear hilos

Los hilos (threads) permiten generar una serie de posts conectados a partir de un mismo tema.

### Pasos

1. Andá a **Generar contenido**.
2. Escribí el tema.
3. Marcá **Generar como hilo / thread**.
4. Elegí la cantidad de posts (de 3 a 10).
5. Seleccioná al menos una red social (el hilo se generará sobre el tema).
6. Hacé clic en **Generar**.

### Estructura del hilo

- **Post 1**: gancho fuerte.
- **Posts intermedios**: desarrollo, contexto y ejemplos.
- **Último post**: resumen y CTA.

Cada post se guarda como un borrador individual con `is_thread_post = 1` y un `thread_order`. El primer post es el padre (`thread_parent_id = NULL`) y los siguientes apuntan a él.

### Publicación de hilos

Al publicar un lote que incluye posts de un hilo, el sistema inserta un pequeño delay de 2 segundos entre posts del mismo hilo para respetar los límites de las APIs sociales.

---

## Protección anti-repetición

Antes de generar contenido, el sistema consulta la memoria vectorial de posts aprobados y temas generados recientes.

### Cómo funciona

1. El usuario ingresa un tema y keywords.
2. El sistema busca similitud semántica (> 0.85) en los últimos 30 días.
3. Si encuentra coincidencias, muestra una advertencia con:
   - Los posts similares encontrados.
   - **3 ángulos alternativos** sugeridos por la IA.
4. El usuario puede:
   - Elegir uno de los ángulos sugeridos.
   - Marcar **Generar de todos modo** e ignorar la advertencia.

### Endpoint de verificación

También podés consultar la API directamente:

```bash
POST /admin/api/generate/check-repetition
Content-Type: application/json

{
  "topic": "Transformación digital",
  "keywords": "industria 4.0, IoT",
  "days": 30,
  "threshold": 0.85
}
```

Respuesta:

```json
{
  "hasRepetition": true,
  "similar": [...],
  "suggestedAngles": ["ángulo 1", "ángulo 2", "ángulo 3"]
}
```

---

## Calendario social con campañas

El calendario social ahora destaca las publicaciones vinculadas a campañas:

- **Borde de color**: cada campaña tiene un color distintivo.
- **Badge de campaña**: muestra el nombre de la campaña.
- **Tooltip**: al hacer hover se ve el nombre completo de la campaña.
- **Filtro**: podés filtrar el calendario por campaña.

---

## Prompts maestros

El sistema siembra cuatro prompts maestros en la base de datos:

- `campaign_planner`: planifica la secuencia editorial.
- `campaign_post_writer`: escribe posts coherentes dentro de una campaña.
- `thread_writer`: crea hilos conectados.
- `repetition_guard`: detecta repetición y sugiere ángulos alternativos.

Se pueden revisar y editar desde **Configurar → Prompts**.

---

## Memoria por campaña

Cada post generado dentro de una campaña se guarda en la memoria vectorial con:

- `source`: `campaign_<id>`
- `metadata`: `{ campaign_id, order, draft_id }`

Al generar el siguiente post, el sistema recupera hasta 10 posts anteriores de la misma campaña y se los pasa al LLM con instrucciones explícitas de:

- Mantener coherencia.
- No repetir argumentos ya usados.
- Construir una narrativa progresiva.

Esto garantiza que los posts de una campaña se sientan como capítulos de una misma historia.
