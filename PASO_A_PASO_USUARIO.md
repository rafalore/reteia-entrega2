# 🎯 Paso a paso para vos — 2 horas totales
Todo lo demás ya lo hice. Estos 4 pasos son los que necesitan TU login.

---

## ✅ PASO 1 — Google Search Console (15 min + espera DNS)

### 1.1 Abrir GSC
- Andá a: **https://search.google.com/search-console**
- Login con tu cuenta Google (la que uses para info@comway.com.ar o cualquier Gmail)

### 1.2 Agregar propiedad
- Click en el selector arriba a la izquierda (donde dice "Buscar propiedad" o el nombre de una propiedad si ya tenés) → **"+ Añadir propiedad"**
- Vas a ver dos opciones. **Elegí "Dominio"** (la de la izquierda). NO elijas "Prefijo de URL".
- Pegá exactamente: `comway.com.ar`
- Click **"Continuar"**

### 1.3 Google te muestra un registro TXT
Aparece algo así:
```
google-site-verification=aBcDeFgHiJkLmNoP1234567890
```
Copiá TODO el string (empieza con `google-site-verification=`).

### 1.4 Ir a GoDaddy DNS Manager
- Andá a: **https://dcc.godaddy.com/domains**
- Login con tu cuenta GoDaddy
- Buscá `comway.com.ar` en la lista → click en el dominio
- Solapa **"DNS"** (arriba)
- Click **"Add New Record"** (o "Añadir")

### 1.5 Rellenar el registro TXT
- Type: **TXT**
- Name / Host: **@** (o dejalo vacío — significa "el dominio raíz")
- Value / TXT Value: PEGA el string completo que copiaste de Google
- TTL: **1 Hour** (por defecto)
- Click **"Save"**

### 1.6 Verificar en GSC
- Volvé a la pestaña de Google Search Console
- Click **"Verificar"**
- ⚠️ Si dice "aún no encontrado" esperá 5-10 min y volvé a clickear. Puede tardar hasta 1h (raramente 24-48h).
- Cuando diga ✅ verificado, listo.

### 1.7 Enviar sitemap
- Ya dentro de GSC → menú izquierdo → **"Sitemaps"**
- Donde dice "Añadir un sitemap nuevo" pegá: `sitemap-index.xml`
- Click **"Enviar"**
- Debería mostrar "Estado: Correcto" en unos minutos.

### 1.8 Repetir TODO para comway.com.py
- Volvés a Añadir propiedad → Dominio → `comway.com.py`
- Nuevo TXT (Google te da uno DIFERENTE)
- En GoDaddy, esta vez buscás `comway.com.py` en la lista de dominios
- Mismo proceso: TXT record con name `@` y el valor de Google
- Verificar → Enviar sitemap `sitemap-index.xml`

**Al terminar el paso 1 ya empezó a indexar. Google demora 2-8 semanas en mostrar resultados.**

---

## ✅ PASO 2 — Bing Webmaster Tools (5 min, después del PASO 1)

### 2.1 Abrir Bing WMT
- **https://www.bing.com/webmasters**
- Click **"Sign In"** → **"Sign in with Google"** (mismo login del PASO 1)

### 2.2 Import from Google Search Console
- Después del login, va a preguntar si querés importar de GSC. Click **"Import"**
- Autoriza el acceso a GSC
- Marcá `comway.com.ar` y `comway.com.py` → **"Import"**
- Listo. Bing hereda la verificación y el sitemap automáticamente.

Con IndexNow YA submitido antes por mí, Bing debería empezar a mostrar resultados en 1-3 semanas.

---

## ✅ PASO 3 — Google Business Profile (20 min + 14 días verificación postal)

### 3.1 Abrir GBP
- **https://business.google.com/create**
- Login con tu cuenta Google (misma del PASO 1)

### 3.2 Crear perfil para SALTA
- Nombre del negocio: **Comway**
- Tipo: **Empresa**
- Categoría (buscar y elegir la más específica):
  - Principal: "Proveedor de servicios de telecomunicaciones"
  - Secundarias que también podés añadir después: "Instalador de sistemas de seguridad", "Servicio de instalación de red", "Consultor informático"
- ¿Añadir ubicación física? → **Sí**
- Dirección: `Av. Los Incas 04, Grand Bourg, Salta, Argentina`
- ¿Ofrecés servicios fuera de tu ubicación? → **Sí**
- Áreas de servicio: `Salta, Jujuy, San Miguel de Tucumán`
- Teléfono: `+54 9 387 605 0860`
- Sitio web: `https://comway.com.ar`
- Continuar → Elegir **verificación por postal** (única gratis en AR)
- Google envía una postal con código en 5-14 días → cuando llegue, entrás a GBP → introducís el código

### 3.3 Crear perfil para ASUNCIÓN (mismo proceso)
- Nombre: **Comway Paraguay**
- Dirección: Asunción (poné la calle exacta)
- Categorías idem
- Sitio web: `https://comway.com.py`
- Verificación postal PY

### 3.4 Mientras esperás la postal (importante):
- Subí **10-15 fotos** al perfil (logo, fachada, equipo, obras, cámaras instaladas)
- Llená **horarios** (L-V 09:00-18:00)
- Agregá **servicios** (uno por uno) con descripción y precio "A consultar"
- Escribí una **descripción** de 750 caracteres con keywords naturales
- Añadí **enlaces a redes** (LinkedIn, Instagram)

Sin GBP verificado no aparecés en Google Maps ni en "cerca de mí". Este es el paso más importante para conseguir clientes locales.

---

## ✅ PASO 4 — LinkedIn Company Page (30 min)

### 4.1 Verificar si ya existe
- **https://www.linkedin.com/company/comway** (buscá "Comway" también en la barra de búsqueda)
- Si existe una page vieja que administrás, usala. Si no, creá una nueva.

### 4.2 Crear página
- Desde tu perfil personal LinkedIn: arriba a la derecha "Trabajo" (icono nine dots) → "Crear una página de empresa"
- Tipo: **"Empresa: entre 2 y 200 empleados"**
- Nombre: `Comway`
- URL pública LinkedIn: `linkedin.com/company/comway` (si está tomada, probar `comway-srl` o `comway-argentina`)
- Sitio web: `https://comway.com.ar`
- Sector: **Telecomunicaciones**
- Tipo empresa: **Empresa privada**
- Tamaño: **11-50 empleados** (ajustar a lo real)
- Sede: `Salta, Argentina`
- Logo: subir el de la marca (buscar en `/home/claude/comway-FINAL/public/brand/` — te lo mando por WhatsApp si querés)
- Slogan / eslogan: `Conectamos lo que importa. Pensamos lo que viene.`
- Descripción: pegar del texto de `/nosotros` del sitio (250-1000 caracteres)

### 4.3 Post inaugural
- Publicar 1 post con: "Estrenamos sitio web nuevo → comway.com.ar. Servicios: internet dedicado, IoT, IA aplicada, ciberseguridad. Consultas: WhatsApp +54 9 387 605 0860"
- Etiquetar a las marcas que integran (Cisco, MikroTik, Ubiquiti…) para que puedan repostearlo.

---

## 🎁 EXTRAS opcionales (semana 2+)

### CABASE (Cámara Argentina de Internet)
- https://www.cabase.org.ar/ → membresía paga
- MUY relevante si Comway es ISP con licencia ENACOM. Habilita acceso a IXP y da backlink de autoridad.

### CAIoT (Cámara Argentina de IoT)
- https://iot.org.ar/es_ES/asociate/ | caiot@iot.org.ar
- ~$75k ARS alta + $80k/mes. Descuento para socios CABASE.

### Cámara de Comercio e Industria de Salta
- https://www.comerciosalta.com/ | España 339, Salta
- Asociación presencial. Backlink local Salta.

### ENACOM — verificar tu registro público
- Buscá "Comway" en https://www.enacom.gob.ar/licenciatarios_p5673
- Si el link a comway.com.ar no aparece o está mal → llamar 0800-333-3344 para actualizar. Este backlink `.gob.ar` es oro.

### CONATEL Paraguay
- https://www.conatel.gov.py/registro-n-s-t/ → registro de proveedor. Backlink `.gov.py`.

### Cámara Nacional de Comercio y Servicios PY
- https://cncsp.com.py/ | secretaria@cncsp.com.py | Estrella 550, Asunción

### Crunchbase (aparecer en Perplexity/ChatGPT)
- https://www.crunchbase.com/add-new
- Perfil gratis. Los LLMs consumen esta base para responder preguntas de empresas.

---

## 📅 Timeline realista

| Semana | Qué esperar |
|---|---|
| Semana 1 | Bing empieza a mostrar resultados (por IndexNow) |
| Semana 2-4 | Google indexa el sitemap completo |
| Semana 3-6 | Rankings iniciales para keywords long-tail ("internet dedicado salta") |
| Mes 2 | Google Maps activo (postal verificada) — empezás a recibir llamados "cerca de mí" |
| Mes 2-4 | Rankings para keywords competitivas ("redes empresas argentina") |
| Mes 3-6 | Aparecés en ChatGPT/Perplexity (dependen de Common Crawl) |
| Mes 6-12 | Autoridad estable + tráfico orgánico consistente |

**Sin los pasos 1-4 nada de esto pasa.** El SEO técnico está impecable, pero necesita el "empujón" de verificación.
