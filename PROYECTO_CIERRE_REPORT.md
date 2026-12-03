# Proyecto Comway — Reporte de Cierre de Fases

**Fecha:** 2026-05-04
**Sitio principal:** comway.com.ar (Argentina + Paraguay multi-locale)
**Preview:** http://192.168.200.7:8085/

---

## 1. Tabla de fases

| Fase | Alcance                                                    | Status         | Notas                                                          |
|------|------------------------------------------------------------|----------------|----------------------------------------------------------------|
| 0    | Inventario y backup completo de hosting GoDaddy            | ✅ COMPLETADO  | Backup 13 dominios + DB (`/home/claude/godaddy-backup/`)       |
| 1    | Sitio Comway v3 (Astro multi-locale AR/PY/EN/PT/ZH)        | ✅ COMPLETADO  | Build 118 páginas en 3.84s. Smoke test pasa                    |
| 2    | Página "en construcción" reusable para 5 dominios addon    | ✅ COMPLETADO  | Deploy a 5 dominios via rsync. SSL OK                          |
| 3    | Migración smartideas.com.ar (WP → Astro)                   | 📋 PLAN listo  | NO ejecutar sin aprobación cliente. Ver `SMARTIDEAS_MIGRATION_PLAN.md` |

---

## 2. URLs finales

### 2.1 Sitio principal Comway (preview)

Base preview: `http://192.168.200.7:8085`

| URL                                | Status |
|------------------------------------|--------|
| `/`                                | 200    |
| `/ar/`                             | 200    |
| `/ar/ia`                           | 200    |
| `/ar/blog`                         | 200    |
| `/ar/servicios/empresas`           | 200    |
| `/ar/servicios/hogar`              | 200    |
| `/ar/legal/contrato`               | 200    |
| `/ar/legal/privacidad`             | 200    |
| `/ar/nosotros`                     | 200    |
| `/ar/contacto`                     | 200    |
| `/py/`                             | 200    |
| `/py/ia`                           | 200    |
| `/py/blog`                         | 200    |
| `/py/servicios/empresas`           | 200    |
| `/py/legal/contrato`               | 404 ✓  |
| `/py/legal/privacidad`             | 200    |
| `/py/nosotros`                     | 200    |
| `/py/contacto`                     | 200    |

> `/py/legal/contrato` debe ser 404: PY no tiene contrato STIC porque Comway Paraguay opera bajo distinto régimen.

### 2.2 5 dominios "en construcción" deployados

| Dominio                            | URL                                       | Status |
|------------------------------------|-------------------------------------------|--------|
| elbodegonsalta.com.ar              | https://elbodegonsalta.com.ar/            | 200    |
| intersanlo.com.ar                  | https://intersanlo.com.ar/                | 200    |
| laaguadaclubdecampo.com.ar         | https://laaguadaclubdecampo.com.ar/       | 200    |
| slacconsultora.com.ar              | https://slacconsultora.com.ar/            | 200    |
| tipal.com.ar                       | http://tipal.com.ar/                      | 200 ⚠️ |

> ⚠️ **tipal.com.ar:** HTTP funciona OK con la página de construcción, pero **el certificado SSL es autofirmado** (`CN=tipal.com.ar.comway.com.ar`). acme.sh aún no emitió Let's Encrypt para este dominio. Los otros 4 ya tienen cert Let's Encrypt válido. Acción: re-correr acme.sh para tipal.com.ar.

Página única: `/home/claude/en-construccion/index.html` (10.5 KB) + `logo-comway.webp` (19.9 KB) = **~30 KB total**.

### 2.3 Producción

- comway.com.ar **está pendiente de deploy a hosting**.
- Los dominios addon ya están en producción con la página "en construcción".

---

## 3. Comando de deploy a producción

### 3.1 Build local

```bash
cd /home/claude/comway-FINAL
bun run build
```

### 3.2 Deploy a GoDaddy (rsync sobre SSH)

```bash
SSHPASS='Int3rsanlo@' sshpass -P 'passphrase' -e rsync -avz --delete-after \
  --exclude '.well-known' --exclude 'cgi-bin' --exclude '.htaccess' \
  -e "ssh -i ~/.ssh/godaddy_comway -o StrictHostKeyChecking=accept-new" \
  /home/claude/comway-FINAL/dist/ \
  dfofzs4xipny@comway:/home/dfofzs4xipny/public_html/
```

> **IMPORTANTE:** los `--exclude` evitan borrar `.well-known/` (renovación SSL) y `.htaccess` (rewrites cPanel).

### 3.3 Re-deploy "en construcción" (idempotente)

```bash
for d in elbodegonsalta.com.ar intersanlo.com.ar laaguadaclubdecampo.com.ar slacconsultora.com.ar tipal.com.ar; do
  SSHPASS='Int3rsanlo@' sshpass -P 'passphrase' -e rsync -avz \
    --exclude '.well-known' --exclude 'cgi-bin' --exclude '.htaccess' \
    -e "ssh -i ~/.ssh/godaddy_comway -o StrictHostKeyChecking=accept-new" \
    /home/claude/en-construccion/ \
    dfofzs4xipny@comway:/home/dfofzs4xipny/$d/
done
```

---

## 4. Pendientes que dependen del cliente

### 4.1 Datos / validación

- [ ] **Aprobar el sitio Comway v3 en preview** (revisar `/ar/`, `/py/`, IA, contacto, contratos legales)
- [ ] Confirmar **número de WhatsApp** definitivo (actualmente +54 9 387 605 0860)
- [ ] Validar **disclaimers fiscales** AR / PY con contador / abogado
- [ ] Confirmar **Patente PY 0138484** y RUC PY 80129634-0
- [ ] Confirmar **CUIT AR 30-71227020-5** y licencia ENACOM 52-E/2017
- [ ] Decidir contenido del campo `[Nº Inscripción AAIP base de datos]` en `privacidad.md` o eliminarlo si no aplica

### 4.2 Imágenes adicionales

- [ ] Fotos reales del **NOC** (actualmente placeholders generados con IA)
- [ ] Fotos del **equipo técnico en campo** y obras realizadas
- [ ] Logos de **clientes destacados** con autorización para mostrar
- [ ] Fotos reales de **proyectos** mencionados (radio rural, barrio cerrado, escuelas) — actualmente narrativas anónimas

### 4.3 Validaciones legales

- [ ] **Abogado matriculado AR** firme `legal-ar/contrato.md`, `terminos.md`, `privacidad.md`
- [ ] **Abogado matriculado PY** firme `legal-py/terminos.md`, `privacidad.md`, `aviso-legal.md`
- [ ] Decidir **inscripción AAIP** del registro de bases de datos (Argentina) — si aplica
- [ ] Validar **banner de cookies** según última disposición AAIP

### 4.4 SSL pendiente

- [ ] **tipal.com.ar SSL:** re-correr acme.sh / cPanel AutoSSL para emitir Let's Encrypt válido. Mientras tanto, browsers muestran warning. Los otros 4 dominios ya tienen Let's Encrypt OK.

### 4.5 Integraciones

- [ ] Activar **Instagram Graph API** una sola vez (actualmente links a perfil sin feed embebido)
- [ ] Conectar **Google Analytics 4** + Search Console
- [ ] Configurar **submit-form.php** para mandar emails reales a `info@comway.com.ar`

---

## 5. Próximos pasos sugeridos

### Hoy (2026-05-04)
- Cliente revisa el preview en `http://192.168.200.7:8085/`
- Decide: aprobar v3 o pedir ajustes finales
- Decide si pasamos a Fase 3 (smartideas) o priorizamos otra cosa

### Mañana (2026-05-05)
- Activar **Instagram Graph API** (1 vez, ~30 min) → token long-lived en `.env`
- Deploy a producción de `comway.com.ar`
- Verificar SSL renovado (acme.sh) y `.well-known` intacto

### Esta semana
- Validación legal con abogado matriculado AR + PY
- Reemplazar imágenes placeholder con fotos reales del cliente (NOC, equipo, obras)
- Configurar Google Search Console y subir sitemap

### Este mes
- Métricas SEO iniciales: posición AR vs PY en keywords objetivo
- Si conversión < 2%: ajustar copy de CTAs en `/contacto` y `/servicios/empresas`
- Iniciar **Fase 3 (smartideas)** si Comway estable y cliente disponible
- Considerar migración de los 5 dominios addon a sitios propios (cuando el cliente tenga contenido para cada uno)

### Trimestre
- A/B test de variantes de hero AR vs hero PY
- Blog: 1 post mensual sobre IA / domótica / fibra (ya hay 5 MDX como base)
- Backlinks desde cámaras / asociaciones del sector

---

## 6. Validaciones de smoke test (registro)

- [x] Build pasa sin errores: 118 páginas en 3.84s
- [x] /ar/legal/contrato ya **NO menciona AAIP** (0 ocurrencias en HTML)
- [x] /py/legal/contrato responde 404 (correcto, PY sin contrato STIC)
- [x] Footer AR **no muestra "AAIP"** sin número
- [x] Disclaimer AR: *"Sitio creado y operado por Comway SRL (Argentina)."* (sin mención PY)
- [x] Disclaimer PY: *"Sitio creado y operado por Comway Paraguay S.A."* (sin mención AR)
- [x] Instagram = `https://www.instagram.com/comwaylatam/`
- [x] LinkedIn = `https://www.linkedin.com/company/comway-s-r-l`
- [x] Logo header: `logo-con-slogan.webp` (texto + slogan visibles)
- [x] 5 servicios empresas: Internet Dedicado, Obras Telecom, Consultoría IA, IoT Empresarial, **Desarrollo Web**
