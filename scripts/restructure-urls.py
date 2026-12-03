#!/usr/bin/env python3
"""
Post-build URL restructure:
  - dist/ar/* → dist-final/  (AR vive en /, sin /ar/)
  - dist/py/* → dist-final-py/  (PY vive en /, sin /py/)

Reglas de reescritura dentro de HTML / JSON / XML:
  - "/ar/..."  → "/..."        (cuando es prefijo de path interno)
  - "/py/..."  → "/..."        (en dist/py/* el prefijo es /py/)
  - "https://comway.com.ar/ar/..." → "https://comway.com.ar/..."
  - "https://comway.com.ar/py/..." → "https://comway.com.py/..."
  - hreflang: ar-AR/es-AR canonical → comway.com.ar (sin /ar)
  - hreflang: PY → comway.com.py
"""
import os, re, shutil, sys

ROOT = "/home/claude/comway-FINAL"
DIST = os.path.join(ROOT, "dist")
OUT_AR = os.path.join(ROOT, "dist-final-ar")
OUT_PY = os.path.join(ROOT, "dist-final-py")

# Extensiones de texto a reescribir
TEXT_EXTS = {".html", ".xml", ".json", ".js", ".css", ".txt", ".webmanifest"}


def rewrite_for_ar(s: str) -> str:
    # PY absolute → cambia dominio
    s = s.replace("https://comway.com.ar/py/", "https://comway.com.py/")
    s = s.replace("https://comway.com.ar/py\"", "https://comway.com.py/\"")
    # AR absolute → quita /ar/
    s = s.replace("https://comway.com.ar/ar/", "https://comway.com.ar/")
    s = s.replace("https://comway.com.ar/ar\"", "https://comway.com.ar/\"")
    s = s.replace("https://comway.com.ar/ar'", "https://comway.com.ar/'")
    # Paths internos
    s = re.sub(r'(["\'(=\s])/ar/', r'\1/', s)
    s = re.sub(r'(["\'(=\s])/ar(["\'\)\s>])', r'\1/\2', s)
    # /py/ internal → comway.com.py absolute (cross-domain link)
    s = re.sub(r'(href|src)=(["\'])/py/', r'\1=\2https://comway.com.py/', s)
    s = re.sub(r'(href|src)=(["\'])/py(["\'])', r'\1=\2https://comway.com.py/\3', s)
    return s


def rewrite_for_py(s: str) -> str:
    # AR absolute (en hreflang/canonical) → cambia dominio
    s = s.replace("https://comway.com.ar/ar/", "https://comway.com.ar/")
    s = s.replace("https://comway.com.ar/ar\"", "https://comway.com.ar/\"")
    # PY absolute → quita /py/
    s = s.replace("https://comway.com.ar/py/", "https://comway.com.py/")
    s = s.replace("https://comway.com.ar/py\"", "https://comway.com.py/\"")
    s = s.replace("https://comway.com.py/py/", "https://comway.com.py/")
    # Paths internos
    s = re.sub(r'(["\'(=\s])/py/', r'\1/', s)
    s = re.sub(r'(["\'(=\s])/py(["\'\)\s>])', r'\1/\2', s)
    # /ar/ internal → comway.com.ar absolute (cross-domain link)
    s = re.sub(r'(href|src)=(["\'])/ar/', r'\1=\2https://comway.com.ar/', s)
    s = re.sub(r'(href|src)=(["\'])/ar(["\'])', r'\1=\2https://comway.com.ar/\3', s)
    return s


def copy_with_rewrite(src_dir: str, out_dir: str, rewriter):
    if os.path.exists(out_dir):
        shutil.rmtree(out_dir)
    for root, _, files in os.walk(src_dir):
        rel = os.path.relpath(root, src_dir)
        out_root = os.path.join(out_dir, rel) if rel != "." else out_dir
        os.makedirs(out_root, exist_ok=True)
        for fn in files:
            sp = os.path.join(root, fn)
            dp = os.path.join(out_root, fn)
            ext = os.path.splitext(fn)[1].lower()
            if ext in TEXT_EXTS:
                with open(sp, "r", encoding="utf-8", errors="replace") as f:
                    s = f.read()
                s = rewriter(s)
                with open(dp, "w", encoding="utf-8") as f:
                    f.write(s)
            else:
                shutil.copy2(sp, dp)


def copy_shared_assets(out_dir: str):
    """Copia los assets compartidos del dist root (no requieren rewrite de URLs)."""
    SHARED = ["_astro", "brand", "img", "logos", "uploads", "legal-pdf", "og",
              "icon", "icons", "images", "flags", "slider", "blog",
              "l1nk_qr", "api", "assets", "video", "reteia", "veneia",
              "favicon.ico", "favicon.svg", "robots.txt", "llms.txt",
              "llms-full.txt",
              "manifest.json", "site.webmanifest", "apple-touch-icon.png",
              "favicon-16x16.png", "favicon-32x32.png",
              "submit-form.php", "vendor", ".htaccess", ".well-known",
              "sitemap-index.xml", "sitemap-0.xml", "404.html"]
    for asset in SHARED:
        src = os.path.join(DIST, asset)
        if not os.path.exists(src):
            continue
        dst = os.path.join(out_dir, asset)
        if os.path.isdir(src):
            # Merge en lugar de reemplazar — assets compartidos como /blog/ tienen
            # imágenes en /dist/blog/ y el index.html viene de /dist/ar/blog/.
            shutil.copytree(src, dst, symlinks=True, dirs_exist_ok=True)
        else:
            shutil.copy2(src, dst)


def main():
    print("=== Procesando AR (dist/ar → dist-final-ar) ===")
    copy_with_rewrite(os.path.join(DIST, "ar"), OUT_AR, rewrite_for_ar)
    copy_shared_assets(OUT_AR)
    n = sum(1 for _ in os.walk(OUT_AR) for _ in _[2])
    print(f"  {n} archivos procesados (incluye assets compartidos)")

    print("=== Procesando PY (dist/py → dist-final-py) ===")
    copy_with_rewrite(os.path.join(DIST, "py"), OUT_PY, rewrite_for_py)
    copy_shared_assets(OUT_PY)
    n = sum(1 for _ in os.walk(OUT_PY) for _ in _[2])
    print(f"  {n} archivos procesados (incluye assets compartidos)")

    print("=== Rewriting sitemap (split AR / PY) ===")
    sm_src = os.path.join(DIST, "sitemap-0.xml")
    if os.path.exists(sm_src):
        with open(sm_src) as f:
            sm = f.read()

        url_re = re.compile(r"<url>.*?</url>", re.DOTALL)
        urls = url_re.findall(sm)
        ar_urls, py_urls = [], []
        for u in urls:
            if "comway.com.ar/py/" in u or "comway.com.ar/py<" in u:
                py_urls.append(
                    u.replace("comway.com.ar/py/", "comway.com.py/")
                     .replace("comway.com.ar/py<", "comway.com.py<")
                )
            elif "comway.com.ar/ar/" in u or "comway.com.ar/ar<" in u:
                ar_urls.append(
                    u.replace("comway.com.ar/ar/", "comway.com.ar/")
                     .replace("comway.com.ar/ar<", "comway.com.ar<")
                )
            else:
                ar_urls.append(u)

        head = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">'
        with open(os.path.join(OUT_AR, "sitemap-0.xml"), "w") as f:
            f.write(head + "".join(ar_urls) + "</urlset>")
        with open(os.path.join(OUT_PY, "sitemap-0.xml"), "w") as f:
            f.write(head + "".join(py_urls) + "</urlset>")

        # sitemap-index.xml
        sm_idx_src = os.path.join(DIST, "sitemap-index.xml")
        if os.path.exists(sm_idx_src):
            with open(sm_idx_src) as f:
                idx = f.read()
            with open(os.path.join(OUT_AR, "sitemap-index.xml"), "w") as f:
                f.write(idx)
            with open(os.path.join(OUT_PY, "sitemap-index.xml"), "w") as f:
                f.write(idx.replace("comway.com.ar", "comway.com.py"))
        print(f"  AR sitemap: {len(ar_urls)} URLs / PY sitemap: {len(py_urls)} URLs")

    # robots.txt — copiar a ambos (apunta al sitemap propio)
    robots_src = os.path.join(DIST, "robots.txt")
    if os.path.exists(robots_src):
        with open(robots_src) as f:
            robots = f.read()
        with open(os.path.join(OUT_AR, "robots.txt"), "w") as f:
            f.write(robots)
        with open(os.path.join(OUT_PY, "robots.txt"), "w") as f:
            f.write(robots.replace("comway.com.ar", "comway.com.py"))

    # IndexNow key — Bing/Yandex verifican https://<host>/<key>.txt en la raíz.
    # El integration de astro.config.mjs lo escribe en dist/ raíz; hay que
    # copiarlo a la raíz pública de cada dominio (AR y PY).
    for fn in os.listdir(DIST):
        if re.fullmatch(r"[0-9a-f]{32}\.txt", fn):
            shutil.copy2(os.path.join(DIST, fn), os.path.join(OUT_AR, fn))
            shutil.copy2(os.path.join(DIST, fn), os.path.join(OUT_PY, fn))
            print(f"  IndexNow key copiado: {fn}")

    print("\n✓ Done. Deploy:")
    print(f"  AR → public_html/  (raíz comway.com.ar)")
    print(f"  PY → public_html/comway.com.py/  (raíz comway.com.py)")


if __name__ == "__main__":
    main()
