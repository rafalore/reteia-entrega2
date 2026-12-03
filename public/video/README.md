# Hero Video Loop

Drop a `hero.webm` file in this folder to enable the looping video background
in the home Hero. If the file is missing, `HeroV2.astro` falls back to the
static animated background (no JS or layout changes required).

## Specs

- **Format**: WebM (VP9 codec preferred, AV1 acceptable). MP4/H.264 is **not**
  used to keep file size minimal and patent-free.
- **Resolution**: 1920 x 1080 (Full HD, 16:9). Will scale via `object-fit: cover`.
- **Duration**: 6 to 10 seconds, designed to loop seamlessly (frame N = frame 1).
- **Frame rate**: 24 or 30 fps.
- **Bitrate**: target ≤ 1.4 Mbps. Final file **must be ≤ 2 MB**.
- **Audio**: none (video must be silent so it can autoplay on iOS Safari).
- **Color**: dark, cyan/blue tinted to match brand. Avoid bright whites
  that would clash with overlay UI text.

## Required companions

When you add `hero.webm`, also add:

- `/public/video/hero-poster.jpg` — first-frame poster (1920x1080, ≤ 200 KB).
  Used by `<video poster="...">` while the video is loading and as fallback
  on devices that block autoplay.

## Encoding example (ffmpeg)

```bash
ffmpeg -i source.mov \
  -an \
  -c:v libvpx-vp9 -b:v 1200k -minrate 600k -maxrate 1800k \
  -vf "scale=1920:1080,fps=30" \
  -t 8 \
  -row-mt 1 -threads 4 \
  hero.webm

ffmpeg -i hero.webm -vframes 1 -q:v 4 hero-poster.jpg
```

## Behaviour

`HeroV2.astro` performs a HEAD probe at build time for `/video/hero.webm`. If
the file is present, it renders a `<video autoplay muted loop playsinline>`
behind the existing animated background. Otherwise the section behaves
exactly as before.
