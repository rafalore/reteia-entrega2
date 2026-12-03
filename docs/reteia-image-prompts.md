# Prompts de imágenes para Reteia

Usá estos prompts en Midjourney, DALL·E, Leonardo, Stable Diffusion u otra IA generativa para reemplazar los gráficos SVG actuales de la landing por imágenes profesionales.

## Paleta de marca

- Fondo oscuro: `#0F172A`
- Azul eléctrico: `#2563EB`
- Violeta IA: `#7C3AED`
- Ámbar acento: `#F59E0B`
- Blanco/cards: `#F8FAFC` con transparencia
- Estilo: UI de SaaS moderno, glassmorphism, bordes suaves, sombras azul/violeta, sin ruido.

---

## 1. Hero Dashboard — `reteia-hero-dashboard.webp`

**Uso:** Imagen principal del hero, al lado del texto.

**Dimensiones:** 1920×1280 px (formato horizontal 3:2).

**Prompt:**
```
Modern dark-mode SaaS dashboard mockup for an AI social media management platform called Reteia. Floating browser window with sidebar, editorial calendar, AI content composer, analytics KPI cards and connected social network icons. Deep navy background #0F172A, electric blue #2563EB and AI violet #7C3AED accents, amber #F59E0B highlights. Glassmorphism cards, subtle gradient glows, clean minimal UI, no text labels, professional product screenshot style, 3/4 perspective, 8k render.
```

---

## 2. AI Content Generation — `reteia-ai-generation.webp`

**Uso:** Sección "Cómo funciona la IA".

**Dimensiones:** 1600×1200 px (4:3).

**Prompt:**
```
Abstract 3D illustration of an AI brain generating multimedia content. A glowing neural network sphere emits beams that transform into a text document, an image thumbnail, a video player and an audio waveform. Dark background #0F172A, blue #2563EB and violet #7C3AED gradients, amber #F59E0B sparks. Futuristic, clean, glassmorphism, no text, professional SaaS hero illustration, 8k.
```

---

## 3. Connected Social Networks — `reteia-social-networks.webp`

**Uso:** Sección de integraciones / publicación multi-red.

**Dimensiones:** 1920×1080 px (16:9).

**Prompt:**
```
Futuristic hub-and-spoke network visualization for a social media platform. A central glowing Reteia node in blue #2563EB and violet #7C3AED connects to official social media icons (LinkedIn, X, Instagram, TikTok, Facebook, YouTube, Bluesky, Pinterest, Threads, Mastodon, Google, Blog) arranged in a circle. Dark background #0F172A, glassmorphism connections, soft glows, clean minimal style, no text, 8k.
```

---

## 4. Analytics & KPIs — `reteia-analytics.webp`

**Uso:** Sección de analytics / demo del panel / ROI.

**Dimensiones:** 1920×1280 px (3:2).

**Prompt:**
```
Dark-mode analytics dashboard illustration for a social media SaaS. Line charts trending up, bar charts, engagement KPI cards, audience growth graph, calendar heatmap. Color palette navy #0F172A, electric blue #2563EB, violet #7C3AED, emerald #10B981 and amber #F59E0B. Glassmorphism cards, soft neon glows, clean professional UI, no readable text, 8k render.
```

---

## 5. Editorial Workflow — `reteia-workflow.webp`

**Uso:** Sección de calendario editorial / aprobaciones.

**Dimensiones:** 1600×1200 px (4:3).

**Prompt:**
```
Modern editorial calendar workflow illustration for a marketing team. A sleek calendar grid with content cards, approval checkmarks, user avatars and a timeline flow. Dark background #0F172A, blue #2563EB and violet #7C3AED cards, amber #F59E0B approved badges. Glassmorphism, soft shadows, clean SaaS style, no text, 8k.
```

---

## 6. Brand Logo Wallpaper — `reteia-logo-watermark.webp`

**Uso:** Marca de agua sutil en secciones grandes (hero, CTA).

**Dimensiones:** 2400×1600 px (3:2).

**Prompt:**
```
Minimalist abstract tech background. A very subtle, oversized "R" glyph made of connected nodes and lines, like a social graph, fading into a dark navy background #0F172A. Electric blue #2563EB and violet #7C3AED gradient glows. Soft, elegant, not distracting, suitable as a website watermark, 8k.
```

---

## Notas para el diseñador / IA

- Evitar texto legible en las imágenes; la web ya lo provee.
- Mantener fondo oscuro para que haga blend con la landing.
- Exportar en `.webp` para peso reducido.
- Subir las imágenes a `/public/reteia/` y reemplazar los `<svg>` correspondientes en `src/pages/reteia.astro`.
