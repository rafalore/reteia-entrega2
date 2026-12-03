---
title: Guía De Usuario — Knowledge Base + Prompt Factory
description: Los prompts que usan las IAs del panel para escribir, diseñar y responder en nombre de tu marca se construyen automáticamente a partir de tus fuentes reales…
audience: user
tags: [knowledge, user, guide, guia, usuario, base]
last_verified: 2026-10-21 (pendiente re-verificación)
status: draft
---
> [!INFO]
> Guía paso a paso (para usuarios no técnicos) del módulo **Knowledge Base + Prompt Factory**. Todo se hace desde el wizard **`/admin/knowledge`**, en 4 pasos.

# 📖 Guía de usuario — Knowledge Base + Prompt Factory

## ¿Para qué sirve?

Los prompts que usan las IAs del panel para escribir, diseñar y responder en nombre de tu marca se construyen **automáticamente a partir de tus fuentes reales** (tu sitio web, tus documentos, tus respuestas). Así nunca quedan "mal a mano": si un dato no está en las fuentes, el sistema lo marca como `[COMPLETAR]` en vez de inventarlo, y nada se activa sin tu aprobación.

---

## Paso 1: Fuentes

Cargá todo lo que la IA debería saber de tu marca. Podés mezclar varios tipos:

- **Sitio web** — ingresá la URL (ej. `https://www.tumarca.com`). El sistema recorre hasta 10 páginas del mismo dominio y guarda el texto de cada una. Si una página falla, queda marcada en rojo como error y podés borrarla o reintentarla.
- **PDF, DOCX, XLSX o CSV** — arrastrá o subí el archivo (presentación comercial, manual de marca, brochure, planilla de precios o catálogo). El texto se extrae automáticamente. Tope: **10 MB** por archivo. Si el PDF se ve raro, instalá `pdftotext` en el servidor: mejora mucho la extracción.
- **Preguntas y respuestas** — el wizard te hace preguntas guiadas (¿quién es tu audiencia?, ¿qué te diferencia?, ¿qué jamás diría tu marca?). Respondé con tus palabras; cada par pregunta/respuesta es una fuente.
- **Posts propios** — activá el toggle para importar hasta 50 publicaciones ya publicadas desde el panel. Así la IA aprende tu estilo real.

> [!TIP]
> Podés cargar varias fuentes, verlas en la lista, borrar las que no sirvan y re-extraer las páginas web cuando el sitio cambie (botón *Re-extraer*).

---

## Paso 2: Revisar conocimiento

Cuando tengas fuentes listas, tocá **Consolidar con IA**. La IA fusiona todo en tu **Base de conocimiento de marca** (una sola por empresa):

- **Identidad, Audiencia, Tono, Diferenciadores, Estilo visual** — texto libre editable.
- **Glosario** — la jerga propia de tu empresa con sus definiciones.
- **Frases prohibidas** — una por línea (ver abajo).
- **Claims permitidos** — afirmaciones verificables que tu marca sí puede hacer.

> [!IMPORTANT]
> Donde la IA no encontró un dato en las fuentes, dejó `[COMPLETAR]`. **Revisá cada campo y reemplazá los placeholders antes de activar**: un campo `[COMPLETAR]` se omite al generar prompts (la IA no se entrena con placeholders) y un claim o frase prohibida `[COMPLETAR]` se ignora en la validación.

Editá lo que quieras a mano y guardá. La KB queda en estado **borrador** hasta que la actives.

---

## Frases prohibidas (ABM): qué son y por qué importan

Las frases prohibidas son cosas que tu marca **jamás diría**. Anotalas **una por línea**, por ejemplo:

```
los mejores del mercado
precios imposibles de igualar
garantía de por vida
la solución definitiva

```

Por qué importan:

- Cada prompt generado incluye la sección *"Frases prohibidas — Nunca uses estas frases, ni variantes cercanas"*. La IA las evita en **todo** contenido de la marca.
- En la validación, si una sola frase prohibida aparece en las muestras, **el score cae a 0 automáticamente**. Es la regla más dura del sistema.
- Sirven para cumplir publicidad (nada de superlativos falsos o claims que no podés respaldar) y para mantener la voz de marca consistente entre redes y personas del equipo.

---

## Paso 3: Generar prompts

1. Seleccioná los **ámbitos** que necesitás con los checkboxes: los maestros (sistema, imagen, edición de imagen, video, audio, community) y/o cada red social, blog SEO, ads, respuestas de bandeja, guion de video y newsletter.
2. Tocá **Generar**. Por cada ámbito vas a ver el prompt completo (plantilla específica + tu base de conocimiento inyectada).
3. **Editá a mano** lo que quieras ajustar en la vista previa de cada prompt.

> [!NOTE]
> Cada prompt generado se guarda automáticamente como **versión borrador**. Generar no activa nada todavía.

---

## Paso 4: Validar y activar

1. Para cada prompt, tocá **Probar**: la IA genera 2 piezas de contenido de prueba **sin publicar ni activar nada** y las evalúa contra tu KB.
2. Revisá el resultado:
   - **Score** de 0 a 100 (frases prohibidas 40, claims 20, tono 20, formato 20).
   - **Checklist** con ✅/❌ por ítem: frases prohibidas, claims de marca, tono y sustancia, formato y longitud.
   - **Muestras** de contenido generado para leer con tus ojos.
3. Si el score te convence, tocá **Activar**. Al activar:
   - La versión anterior del mismo ámbito queda **archivada** (no se pierde).
   - El prompt se escribe en el sistema como el prompt activo de ese ámbito: el resto del panel lo usa igual que siempre.
4. Si algo salió mal, no hay drama: activá otra versión o usá **Rollback** (ver abajo).

> [!TIP]
> Activá la KB primero (toggle de estado en Paso 2). Los prompts se pueden probar con la KB en borrador, pero activar versiones con una KB todavía sin aprobar puede propagar datos `[COMPLETAR]`.

---

## Historial de versiones, rollback y diff

- En el historial de cada ámbito ves todas las versiones con su número, estado (borrador/activa/archivada), score de validación y quién la creó.
- **Rollback**: tomá cualquier versión archivada y restaurala como un borrador nuevo para reactivarla. Nada se borra nunca.
- **Diff**: seleccioná dos versiones y compará línea por línea (`+` agregada, `-` eliminada). Ideal para auditar qué cambió entre dos prompts antes de activar.

---

## Buenas prácticas

- Consolidá la KB cada vez que agregues fuentes importantes; el consolidado siempre parte de las fuentes actuales.
- Mantené los claims permitidos actualizados y verificables: son el techo de lo que la IA puede prometer.
- Repetí la validación después de cualquier edición manual del prompt.
- Revisá el historial antes de activar sobre un ámbito que ya tenía prompt activo.
