# Comway SEO — Plan de Acción Priorizado
Generado: 2026-07-06

## ✅ Ya está HECHO (por Claude, en este ciclo)

- **SEO on-page impecable**: 22 schemas JSON-LD, sitemap, robots permitiendo todos los bots (Google, Bing, GPTBot, ClaudeBot, PerplexityBot), llms.txt, hreflang, geo-targeting, meta tags optimizados.
- **LocalBusiness/ProfessionalService schema** agregado en home AR/PY + landings locales (Salta/Jujuy/Tucumán). Commit `622ddd4`. ← crítico para Google Maps y "cerca de mí".
- **IndexNow** (Bing + Yandex) submitidos: 74 URLs AR + 63 PY. HTTP 202.
- **SSL auditado**: 8 dominios OK. `comway.com.ar` vence 2026-08-02 (27 días) — GoDaddy Managed SSL debería renovarlo. `tipal.com.ar` tiene cert self-signed vencido desde 2022 (separar tarea).

## 🚨 ACCIONES TUYAS (login requerido, ordenadas por impacto)

### DÍA 1 — 2 horas total

#### 1. Google Search Console (via DNS TXT) — 15 min
1. Ir a https://search.google.com/search-console
2. "Añadir propiedad" → tipo **"Dominio"** → pegar `comway.com.ar`
3. Google te da un string tipo `google-site-verification=xxxx`
4. En **GoDaddy DNS Manager**:
   - Products → comway.com.ar → DNS → **Add New Record**
   - Type: **TXT** / Name: **@** / Value: `google-site-verification=xxxx` → Save
5. Volvé a GSC → **Verify** (propaga 1-48h)
6. Post-verificación: Sitemaps → pegar `sitemap-index.xml` → Enviar
7. Repetir todo para `comway.com.py`

#### 2. Bing Webmaster Tools — 5 min (después de GSC)
- https://www.bing.com/webmasters → **Import from GSC** → login Google → autorizar → importa comway.com.ar + sitemap automáticamente. Idem PY.

#### 3. Google Business Profile — 20 min setup + 14 días verificación postal
- https://business.google.com → crear perfil por cada sede: **Salta** (Av. Los Incas 04, Bº Grand Bourg) y **Asunción**.
- Google manda postal con código en 14 días. Sin GBP no aparecés en "cerca de mí" ni Maps.

#### 4. LinkedIn Company Page — 30 min
- Crear página en linkedin.com/company/comway (requiere email @comway.com.ar)
- Setup: logo, descripción, servicios, sede, web comway.com.ar

### SEMANA 1 — Directorios AR

#### 5. ENACOM — verificar registro de licenciatario TIC (backlink `.gob.ar` gratis)
- Buscar "Comway" en https://www.enacom.gob.ar/licenciatarios_p5673 y https://datosabiertos.enacom.gob.ar/dashboards/20170/licencias/
- Si NO aparece con link a comway.com.ar, llamar 0800-333-3344 para actualizar dato de contacto/web.

#### 6. CABASE (Cámara Argentina de Internet) — clave para ISP/telco
- https://www.cabase.org.ar/ — membresía paga. Directorio de socios = backlink dofollow autoridad alta. Habilita IXP.

#### 7. CAIoT (Cámara Argentina de IoT)
- https://iot.org.ar/es_ES/asociate/ | caiot@iot.org.ar
- ~$75k ARS alta + $80k/mes. Descuento para socios CABASE. Perfil en /socios/ = backlink.

#### 8. CESSI (software/IA)
- https://cessi.org.ar/socios/ — servicios de IA/consultoría IT/agentes autónomos.

#### 9. Cámara de Comercio e Industria de Salta
- https://www.comerciosalta.com/ — asociarse presencial (España 339). Backlink local Salta muy relevante geo.

### SEMANA 2 — Paraguay

#### 10. CONATEL PY (regulador telco)
- https://www.conatel.gov.py/registro-n-s-t/ — verificar/inscribir Comway PY. Backlink `.gov.py`.

#### 11. Cámara Nacional de Comercio y Servicios PY
- https://cncsp.com.py/ — secretaria@cncsp.com.py. Estrella 550, Asunción.

### MES 2-3 — AI Search + Prensa

#### 12. Crunchbase (LLMs lo consumen para responder)
- https://www.crunchbase.com/add-new — perfil gratis, alta autoridad.

#### 13. Wikidata (aparecer en Perplexity/ChatGPT)
- Pedir a un tercero que cree entry (conflicto de interés si lo hacés vos)
- Requiere 2-3 fuentes externas independientes (ver #14 abajo)

#### 14. Press releases — 1-2 pitches
- DPL News, TeleSemana, Convergencia LATAM, iProfesional Tech, Infobae Tech
- Ángulos: "IA aplicada en ISP regional NOA", "IoT industrial en Salta", "ENACOM + integración regional"

## 🔧 SSL — Estado y acciones separadas

| Dominio | Vence | Manejado por | Acción |
|---|---|---|---|
| comway.com.ar | 2026-08-02 (27d) | GoDaddy Managed SSL | Vigilar. Si no renueva antes 25-jul: escalar soporte GoDaddy |
| www.comway.com.ar | 2026-08-02 | idem | idem |
| comway.com.py | 2026-10-02 (87d) | acme.sh cron 04:00 | OK, renueva solo |
| www.comway.com.py | 2026-10-02 | idem | OK |
| elbodegonsalta.com.ar | 2026-10-01 (86d) | acme.sh | OK |
| intersanlo.com.ar | 2026-10-02 | acme.sh | OK |
| laaguadaclubdecampo.com.ar | 2026-10-01 | acme.sh | OK |
| slacconsultora.com.ar | 2026-10-01 | acme.sh | OK |
| smartideas.com.ar | 2026-10-01 | acme.sh | OK |
| **smartideas.com.py** | — | — | ⚠️ DNS no resuelve, cert imposible hasta arreglar DNS |
| **tipal.com.ar** | 2022-10-04 (VENCIDO -1370d) | self-signed cPanel | ⚠️ Agregar a acme.sh o dejar site down |

## ⏱️ Timeline esperada de aparición en buscadores

- **Bing**: 1-3 semanas post-GSC/BWT (más rápido gracias a IndexNow ya submitido)
- **Google**: 4-8 semanas post-verificación GSC + sitemap enviado
- **Google Maps "cerca de mí"**: 2-4 semanas post-verificación postal GBP
- **ChatGPT/Perplexity**: 2-6 meses (dependen de Common Crawl y su re-indexado)
- **Aparición para keywords competitivas ("redes Salta", "IoT Argentina")**: 3-6 meses con backlinks buenos
