---
title: Revisión legal — Términos y Privacidad de Reteia (para el abogado)
description: Checklist de revisión profesional de los textos legales de Reteia (Términos y Privacidad) antes de publicar.
audience: internal
tags: [legal, reteia, terms, privacy]
last_verified: 2026-10-16
status: draft
---

# Revisión legal — Términos y Privacidad de Reteia (para el abogado)

**Empresa:** Comway SRL · CUIT 30-71227020-5 (consistente en ambos documentos; confirmar igualmente contra constancia de CUIT)
**Producto:** Reteia (panel SaaS de marketing/IA, comway.com.ar/reteia)
**Documentos a revisar:**
- `src/pages/reteia/terms.astro` (Términos y Condiciones)
- `src/pages/reteia/privacy.astro` (Política de Privacidad)

Ambos redactados en español (Argentina), anclados a: Ley 25.326 de Protección
de Datos Personales + Decreto 1558/2001 + Disposición AAIP 47/2018 + Decisión
DNPDP 4/2019, y Ley 24.240 de Defensa del Consumidor / CCCN.

**Disclaimer:** estos textos son borradores asistidos por IA; requieren tu
validación profesional antes de publicar. No constituyen asesoría legal.

---

## Puntos a validar — Términos (terms.astro)

1. **Cláusula de no reembolso** (§ alrededor de la línea 53): redacción
   conservadora dado el art. 37 Ley 24.240 (cláusulas que impiden reembolso
   pueden ser abusivas). ¿El equilibrio final es defendible?
2. **Cláusula de indemnización** (línea 82): limitada a culpa del cliente,
   sin cubrir dolo ni responsabilidad directa de Comway. ¿Alcance y
   exequibilidad suficientes? (arts. 1117 y 37 Ley 24.240)
3. **Exclusión de garantías** (línea 140): se agregó reintegro proporcional
   por no prestación. ¿Alcanza o se requiere garantía explícita de
   conformidad?
4. **Limitación de responsabilidad** (línea 151): tope de 12 meses de
   abonos, sin excluir daños directos ni responsabilidad no exonerable
   (arts. 1745-1747 CCCN). ¿El tope es adecuado al valor real del servicio?

## Puntos a validar — Privacidad (privacy.astro)

5. **Inscripción DNPDP** (línea 50): el texto afirma inscripción de la base
   de datos conforme Decisión AAIP 4/2019. **Confirmar si la inscripción es
   efectiva antes de publicar**; si no, ajustar el párrafo o gestionarla.
6. **Modelo white-label** (línea 90): calificación de Comway como
   responsable vs. encargado del tratamiento (art. 25 Ley 25.326) según el
   modelo comercial real (venta directa vs. licencia a agencias revendedoras).
7. **Transferencias internacionales** (línea 130): fundamentación bajo
   arts. 12-13 Ley 25.326 (nivel adecuado / consentimiento). La configuración
   del proveedor de IA por el cliente (BYOK) ¿opera como instrucción
   documentada suficiente o se requiere cláusula contractual específica?
8. **Plazos de retención** (línea 157): validar contra obligaciones
   fiscales/comerciales reales (AFIP: 10 años para documentación comercial).
9. **Plazos ARCO** (línea 227): 10 días hábiles iniciales / 30 corridos para
   supresión efectiva; acreditación de identidad. La ley no fija plazos
   expresos (práctica AAIP). ¿Sostenibles operativamente?

## Pendiente de completar

- Fecha de vigencia en ambos documentos (completar al publicar).
- Confirmar el CUIT de Comway SRL (figura 30-71227020-5, consistente en ambos).

## Forma de respuesta

Marcar cada punto con: **OK** / **AJUSTAR** + observación. Los textos fuente
están en el repo; los cambios se aplican sobre los comentarios
`<!-- REVIEW-ABOGADO -->` correspondientes.
