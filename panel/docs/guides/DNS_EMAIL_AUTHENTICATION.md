---
title: Autenticación De Email (SPF, DKIM Y DMARC)
description: Configurá los tres registros DNS que le dicen al mundo que los emails que salen de tu dominio son legítimos. Paso a paso para GoDaddy, con ejemplos exactos y cómo verificar que quedaron bien.
audience: user
tags: [guides, email, dns, spf, dkim, dmarc, godaddy, autenticacion]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Cuando el panel envía campañas de email con tu dominio (por ejemplo `tumarca.com`), los servidores de los destinatarios (Gmail, Outlook) chequean tres "sellos" en el DNS de tu dominio: **SPF**, **DKIM** y **DMARC**. Sin esos sellos, tus correos van a **spam o no llegan**. Esta guía te lleva de cero hasta los tres registros funcionando.

# 📨 Autenticación de email (SPF, DKIM y DMARC)

## Los tres sellos, en una oración cada uno

| Sello | Qué dice | Registro DNS |
|---|---|---|
| **SPF** | "Estos servidores tienen permiso de enviar email por mi dominio." | Un TXT en la raíz del dominio |
| **DKIM** | "Este email viene firmado con mi llave criptográfica." | Un CNAME (el proveedor te da el valor) |
| **DMARC** | "Si un email no pasa SPF/DKIM, hacé esto con él." | Un TXT en `_dmarc.tumarca.com` |

Los tres se cargan donde administrás el DNS de tu dominio. Los ejemplos usan **GoDaddy** (el registrar más común), pero los mismos pasos aplican en cualquier otro (Cloudflare, Namecheap, etc.).

> [!TIP]
> Vas a necesitar entrar al panel de DNS de tu dominio. En GoDaddy: andá a [godaddy.com](https://www.godaddy.com/) → iniciá sesión → **My Products** → al lado de tu dominio, tocá **DNS** (o **Manage DNS**).

---

## 1️⃣ SPF — UN solo registro por dominio

### El error clásico

Los dominios nuevos en GoDaddy ya vienen con un registro SPF creado (para el email de GoDaddy). Cuando querés agregar el del servicio de mailing, GoDaddy te tira:

> **"Solo se permite un registro SPF"** (o en inglés: *"We found multiple SPF records"*).

**Esto es a propósito:** SPF estuvo pensado para ser UN registro único. No podés tener dos. La solución es **combinar los dos en uno solo**.

### Cómo combinarlos

1. En la lista de registros DNS de tu dominio, buscá los registros **TXT** cuyo valor empiece con `v=spf1`.
2. Vas a encontrar algo parecido a esto (ejemplo con GoDaddy + Google + el servicio de mailing del panel):

   ```
   v=spf1 include:esmsv.hostmar.com ~all          ← el del servicio de mailing
   v=spf1 include:_spf.google.com ~all            ← el de Google Workspace
   ```

3. **Borrá ambos** y creá UN registro TXT nuevo que los junta:

   ```
   v=spf1 include:esmsv.hostmar.com include:_spf.google.com ~all
   ```

   Las reglas para combinar:
   - Empezá siempre con `v=spf1`.
   - Copiá **todos** los `include:...` de cada registro viejo, uno tras otro, separados por espacios.
   - Cerrá con **un solo** mecanismo final: `~all` (aceptación "suave", recomendado) o `-all` (rechazo estricto). Si los registros viejos tenían finales distintos, quedate con `~all`.
   - **Nunca** repitas `v=spf1` ni `all` en el medio: el registro tiene que ser una sola línea.

4. Guardá el registro.

> [!WARNING]
> OJO: algunos paneles DNS **dividen la línea** en campos separados (nombre, valor, TTL). El valor completo de SPF va **todo junto en el campo de valor** del TXT. No lo partas en varios registros.

### Si no tenés ningún registro SPF todavía

Creá un registro TXT nuevo con estos datos:

| Campo | Valor |
|---|---|
| **Tipo** | TXT |
| **Nombre / Host** | `@` (la raíz del dominio; en algunos paneles va vacío o el dominio mismo) |
| **Valor** | `v=spf1 include:esmsv.hostmar.com ~all` |
| **TTL** | 1 hora (o el default) |

- Usá `include:esmsv.hostmar.com` si tu email de trabajo está en el servicio de mailing del panel.
- Si además usás Google Workspace para el correo, agregale `include:_spf.google.com` antes del `~all`, como en el ejemplo combinado de arriba.

---

## 2️⃣ DKIM — una firma criptográfica

DKIM se configura con un **registro CNAME** que apunta al servidor del proveedor de mailing (que tiene la llave privada y firma los correos por vos).

| Campo | Valor |
|---|---|
| **Tipo** | CNAME |
| **Nombre / Host** | `esdkim._domainkey` |
| **Apunta a / Value** | `dkim.mkt.esmsv.com` |
| **TTL** | 1 hora (o el default) |

En GoDaddy: en la página de DNS tocá **Add** (o **Add Record**) → tipo **CNAME** → completá los campos de arriba → **Save**.

> [!NOTE]
> Algunos paneles DNS te agregan el dominio automáticamente: si ves el nombre completo `esdkim._domainkey.tumarca.com`, está bien. Lo importante es que quede `dkim.mkt.esmsv.com.` como destino (con o sin el punto final, es lo mismo).

---

## 3️⃣ DMARC — la política

DMARC le dice a los servidores receptores **qué hacer** con los emails que no pasen SPF o DKIM. Se empieza suave y se endurece después de verificar que todo funciona.

### Paso A — Modo observación (empezá acá)

Creá este registro TXT:

| Campo | Valor |
|---|---|
| **Tipo** | TXT |
| **Nombre / Host** | `_dmarc` |
| **Valor** | `v=DMARC1; p=none; rua=mailto:postmaster@tumarca.com` |
| **TTL** | 1 hora |

- `p=none`: no se rechaza nada, solo se **reporta**. Ideal para las primeras semanas.
- Cambiá `postmaster@tumarca.com` por un email tuyo que lea los reportes (o borrá `; rua=...` si no querés recibirlos todavía).

### Paso B — Endurecer a `quarantine`

Después de 1–2 semanas con SPF y DKIM verificados (ver sección siguiente) y sin errores en los reportes:

```
v=DMARC1; p=quarantine; rua=mailto:postmaster@tumarca.com
```

Los emails que fallen van a **cuarentena** (carpeta de spam del destinatario).

### Paso C — Endurecer a `reject`

Cuando estés seguro de que todo el correo legítimo pasa:

```
v=DMARC1; p=reject; rua=mailto:postmaster@tumarca.com
```

Los emails que fallen se **rechazan** en origen. Es el nivel máximo de protección contra suplantación de tu dominio.

> [!IMPORTANT]
> No saltees el modo `none`: si cargás `reject` antes de tener SPF y DKIM bien configurados, **vos mismo** podés bloquear tus propios correos.

---

## ✅ Cómo verificar que quedó bien

Los cambios DNS tardan en propagarse: **de minutos a 48 hs** (en la práctica, GoDaddy suele reflejarlo en menos de 1 hora). Esperá al menos 15–30 minutos antes de verificar.

### Con `dig` (Linux/Mac, o WSL en Windows)

```bash
dig TXT tumarca.com +short
```

Tiene que aparecer **una sola** línea que empiece con `v=spf1`:

```
"v=spf1 include:esmsv.hostmar.com include:_spf.google.com ~all"
```

```bash
dig CNAME esdkim._domainkey.tumarca.com +short
```

Tiene que responder:

```
dkim.mkt.esmsv.com.
```

```bash
dig TXT _dmarc.tumarca.com +short
```

Tiene que responder:

```
"v=DMARC1; p=none; ..."
```

### Con `nslookup` (Windows)

```cmd
nslookup -type=TXT tumarca.com
nslookup -type=CNAME esdkim._domainkey.tumarca.com
nslookup -type=TXT _dmarc.tumarca.com
```

### Verificación externa (sin terminal)

Si no tenés acceso a una terminal, usá un verificador web como [MXToolbox](https://mxtoolbox.com/spf.aspx) o [Google Admin Toolbox checkmx](https://toolbox.googleapps.com/apps/checkmx/): escribí tu dominio y te muestra SPF, DKIM y DMARC en lenguaje claro.

### Chequeo de fondo real

El test definitivo es enviarte un email de prueba desde el panel (desde el composer, con **Enviar test a mí**) y mirar los encabezados del correo recibido en Gmail (opción **"Mostrar original"**): tenés que ver `SPF: PASS`, `DKIM: PASS` y `DMARC: PASS`.

---

## ❌ Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| GoDaddy dice "Solo se permite un registro SPF" | Hay dos TXT que empiezan con `v=spf1`. | Combiná todos los `include:` en UN solo registro (ver sección 1) y borrá los demás. |
| `dig` muestra dos líneas `v=spf1` | SPF duplicado: muchos receptores ignoran el primero o marcan todo como fallo. | Dejá uno solo con todos los includes combinados. |
| Los correos siguen yendo a spam | DKIM o SPF no verifican, o falta el registro. | Repetí la verificación con `dig` y mirá los encabezados "Mostrar original" del correo. |
| `SPF: PASS` pero `DKIM: FAIL` | El CNAME `esdkim._domainkey` no propagó o tiene un typo. | Revisá el nombre exacto (`esdkim._domainkey`) y el destino (`dkim.mkt.esmsv.com`). |
| Cambié algo y no se refleja | Propagación DNS en curso. | Esperá 30 minutos y volvé a verificar; el tope es 48 hs. |
| Reportes DMARC con correos que no son tuyos | Alguien más envía usando tu dominio (o tenés un sistema interno sin SPF). | Agregá su `include:` a tu SPF combinado o endurecá DMARC a `quarantine`. |

---

→ Volvé al [[INDEX|Índice de guías]].
