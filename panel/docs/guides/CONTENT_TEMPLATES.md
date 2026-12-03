---
title: Plantillas de contenido
description: Usá la biblioteca de plantillas para generar contenido más rápido: elegí una plantilla desde el Centro omnicanal con el picker "Elegir plantilla" y gestioná tu biblioteca en /admin/content-templates.
audience: user
tags: [guides, content, templates, plantillas, contenido]
last_verified: 2026-11-12
status: draft
---
# 📋 Plantillas de contenido

Las plantillas son **prompts maestros parametrizados** que te permiten generar contenido más rápido usando estructuras probadas para cada red social, industria y objetivo de negocio.

> [!TIP]
> El panel incluye más de 70 plantillas listas para usar: cloná la que más se acerque a tu necesidad y ajustala a tu marca en vez de empezar de cero.

## ¿Qué es una plantilla?

Cada plantilla combina:

- **Red**: LinkedIn, X, Facebook, Instagram, blog o email.
- **Industria**: Tecnología, Servicios, Retail, Salud, Educación, Industrial o General.
- **Objetivo**: engagement, lead gen, awareness o recruitment.
- **Tono**: profesional, amigable, persuasivo, técnico o inspirador.
- **Variables**: campos editables como `{brand}`, `{topic}`, `{audience}`, que se completan antes de generar.

## Usar una plantilla en el Centro omnicanal

El picker de plantillas vive en el **Centro omnicanal** (`/admin/omni`), en el tab **Crear**:

1. Andá a **Marketing → Centro omnicanal** (`/admin/omni`) y abrí el tab **Crear**.
2. Arriba del formulario, presioná **Elegir plantilla**. Se abre el **Selector de plantillas**.
3. Filtrá por red, industria u objetivo, o buscá por nombre con **Buscar plantilla...** y presioná **Buscar**.
4. Tocá una plantilla para ver la **vista previa**: su prompt y sus variables, que podés editar en el momento (el preview se actualiza solo).
5. Presioná **Rellenar brief**: el prompt con tus variables se carga en el campo **Brief** del formulario (y ajusta el tono y las keywords si la plantilla tiene esas variables). El modal se cierra.
6. Revisá el brief, completá **Objetivo** y **Tono**, y presioná **Generar para todos los canales**.

> [!WARNING]
> Si el brief ya tenía texto escrito, **Rellenar brief** lo reemplaza. Copiá antes lo que quieras conservar.

> [!NOTE]
> El tab **Plantillas** del Centro omnicanal no es el picker: es una tarjeta de acceso a la biblioteca con el botón **Abrir biblioteca**.

## Gestionar la biblioteca (admin)

La biblioteca completa está en **Plantillas de contenido** (`/admin/content-templates`):

1. **Nueva plantilla**: creá una desde cero.
2. **Editar**: cambiá cualquier campo de una plantilla existente.
3. **Clonar**: duplicá una plantilla para hacerle variantes.
4. **Test**: probala con variables de ejemplo y mirá el resultado antes de usarla.
5. **Eliminar**: la saca de la biblioteca (pide confirmación).

Arriba de la tabla podés **filtrar** por red, industria y objetivo, o **buscar** por nombre o prompt. La columna **Usos** cuenta cuántas veces se usó cada plantilla.

### Campos del formulario

- **Nombre**: cómo la vas a reconocer en la biblioteca.
- **Red**, **Industria**, **Objetivo** y **Tono**: las categorías con las que se filtra.
- **Prompt template**: el prompt maestro. Marcá los campos editables con llaves: `{nombre_variable}`.
- **Variables JSON**: los valores por defecto de esas variables, por ejemplo:

```json
{
  "brand": "Mi Empresa",
  "topic": "Tendencias del sector",
  "audience": "gerentes de IT"
}
```

- **Plantilla predeterminada**: marcala para destacarla.

### Buenas prácticas

- Mantené los prompts claros y específicos.
- Limitá las variables a las realmente necesarias.
- Usá el botón **Test** para validar el resultado antes de publicar la plantilla.

## Permisos necesarios

- `templates.view`: ver y explorar plantillas.
- `templates.use`: usar plantillas en el picker y generar previews.
- `templates.manage`: crear, editar, clonar y eliminar plantillas.

Por defecto, **admin**, **editor** y **developer** pueden ver y usar; solo **admin** y **developer** gestionan.

## Cómo rellenar plantillas por API

Los endpoints JSON permiten integrar el picker en otros flujos:

- `GET /admin/api/content-templates` — lista con filtros (`network`, `industry`, `objective`, `q`).
- `POST /admin/api/content-templates/:id/use` — incrementa el contador de uso.
- `POST /admin/api/content-templates/:id/generate` — genera contenido enviando variables en el body.

Ejemplo de body para generar:

```json
{
  "variables": {
    "brand": "Mi Empresa",
    "topic": "Novedades del sector"
  }
}
```

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| No aparecen plantillas | La biblioteca está vacía | Usá **Nueva plantilla** o pedile a un admin que cargue las predeterminadas |
| El preview no reemplaza variables | JSON de variables mal formado | Revisá el campo **Variables JSON** |
| El test no genera texto | No hay proveedor de IA activo | Configurá un LLM ([LLM_SETUP](/admin/docs/guides/LLM_SETUP.md)) |
| No puedo editar | Falta permiso `templates.manage` | Pedí al administrador que te lo asigne |
| "No se encontraron plantillas" en el picker | Los filtros quedaron muy cerrados | Sacá filtros o probá otra búsqueda |

## Véase también

- [OMNICHANNEL](/admin/docs/guides/OMNICHANNEL.md) — el Centro omnicanal, donde está el picker.
- [MASTER_PROMPT](/admin/docs/guides/MASTER_PROMPT.md) — variables de prompts maestros.
- [GENERATE_CONTENT](/admin/docs/guides/GENERATE_CONTENT.md) — generar contenido con IA.
