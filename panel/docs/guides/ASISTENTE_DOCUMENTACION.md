---
title: Asistente de Documentación
description: Cómo usar el asistente de chat de la documentación pública y dar feedback útil para mejorar las guías.
audience: public
tags: [guides, ayuda, asistente, chatbot, docs]
last_verified: 2026-11-12
status: verified
---
# 🤖 Asistente de Documentación

El asistente de documentación te responde preguntas sobre el panel usando **solo** las guías oficiales, y siempre te deja un link para leer más. Esta página te cuenta cómo sacarle el máximo provecho.

## 💬 Cómo usar el asistente

En cualquier página pública de `/docs/` vas a ver el botón flotante **"¿Necesitás ayuda?"**. Al abrirlo:

1. Te saluda y te sugiere preguntas relacionadas con la guía que estás leyendo (los chips arriba del campo de texto).
2. Escribí tu pregunta en lenguaje natural, como se lo contarías a una persona.
3. Mientras piensa, ves una animación de carga; si el asistente de IA no está disponible, te muestra las secciones más cercanas de la documentación igualmente.
4. Cada respuesta incluye **fuentes citadas** con el botón **"Leer más"**, que te lleva directo a la sección exacta de la guía correspondiente.

> [!TIP]
> 💡 Respondé con 👍 o 👎 debajo de cada respuesta. Tu voto queda registrado (sin datos personales) y nos ayuda a detectar guías que hay que mejorar.

> [!INFO]
> ❗ El asistente **solo** conoce la documentación marcada como pública. Nada de documentación interna o de administración puede filtrarse a través de él: si preguntás por algo interno, te va a decir que no tiene esa información.

## 🔗 Validación antes de cada push (opcional)

Este repositorio no tiene CI en GitHub, así que el quality gate de docs es **opt-in** vía un hook local de git. Para activarlo:

```bash
bash scripts/install-git-hooks.sh
```

Eso instala un hook `pre-push` que corre `bun run docs:validate` antes de cada `git push` y bloquea el push si la documentación tiene errores.

> [!INFO]
> 💡 Para saltearlo una vez (por ejemplo, con guías en creación paralela), usá `git push --no-verify`. Para desinstalarlo: `bash scripts/install-git-hooks.sh --remove`.

> [!INFO]
> 🔁 **Re-instalación**: el hook vive en `.git/hooks/` (local, no se versiona ni se clona). Si bajás el repo de cero o borrás `.git`, volvé a correr `bash scripts/install-git-hooks.sh` para reactivar el gate. El script es idempotente.
