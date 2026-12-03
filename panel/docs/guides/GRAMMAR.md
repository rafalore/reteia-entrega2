---
title: Corrector Gramatical
description: El corrector gramatical revisa ortografía, gramática y estilo en el editor WYSIWYG de borradores.
audience: user
tags: [guides, grammar, corrector, gramatical]
last_verified: 2026-11-12
status: draft
---
# Corrector gramatical

El corrector gramatical revisa ortografía, gramática y estilo en el editor WYSIWYG de borradores.

> [!TIP]
> No hace falta montar un servidor de LanguageTool para empezar: el fallback cloud público funciona sin instalación y podés migrar al servidor propio más adelante.

## Proveedores

- **Primario:** LanguageTool self-hosted (`http://localhost:8081/v2/check` por defecto).
- **Fallback Ollama:** modelo local que puede actuar como respaldo.
- **Fallback cloud:** LanguageTool público (`https://api.languagetool.org/api/v2/check`).

## Configuración

1. Andá a **/admin/grammar-config** o completá el wizard en **/admin/wizard/grammar**.
2. Verificá el endpoint de LanguageTool.
3. Opcional: agregá API key, configurá fallbacks y el idioma por defecto.
4. Activá **Revisión automática en el editor WYSIWYG** para ver sugerencias mientras escribís.

## Uso en el editor

1. Abrí un borrador en **Revisar → Revisar** (`/admin/review/:id`).
2. Hacé clic en el botón **ABC✓** de la barra de herramientas o esperá la revisión automática.
3. Hacé clic en un subrayado para ver sugerencias y aplicar cambios.

## Solución de problemas

- **No se encuentra el servidor:** verificá que LanguageTool esté corriendo en la URL configurada.
- **Idioma incorrecto:** cambiá el idioma por defecto en la configuración.
- **Errores de API key:** asegurate de que la key sea válida para el endpoint que estás usando.
