# Control de pedidos del usuario — 20/10/2026

> Swarm de verificación + cierre de brechas. Lead: orquestador principal.
> Fecha de control: 2026-10-21. Proyecto: `/home/claude/comway-FINAL/panel` (y sitio `comway-FINAL/` para lo web).

## Estado legend
- ✅ hecho y verificado · 🟡 parcial · ❌ falta · ⏸️ pausado por decisión del usuario · 🚫 bloqueado por decisión del usuario

## Clusters y pedidos

### V1 — Menús / UI/UX
1. Sidebar: iconos distintos por opción (no el mismo), justificado, no palabras cortadas.
2. Submenus funcionales ("anda muy mal los submenus, no te entran").
3. Menús ordenados (alfabético o por uso); navegación tipo panel de control (carpeta→subcarpeta), intuitiva para no informáticos.
4. Configuración avanzada → Sistema → usuarios llevaba a config general (ruta mal).
5. Hub de config: % de configuración + tilde ✅ / X por tarjeta + indicador de error.
6. Ayuda en pestaña aparte sin sidebar (standalone) — "se achica la ventana de lectura".
7. Bot de ayuda global (FAB) en todo el panel.
8. Link a ayuda correspondiente en cada sección de configuración.
9. Mockup de rediseño de menús ("me gusto el mockup").

### V2 — Wizards
10. Error 403 CSRF en `/admin/wizard/general` (y la regla: errores corregidos en TODOS lados similares).
11. Asistentes con orden numerado (1,2,3… y 3.a, 3.b para pasos juntos).
12. Wizard inicial todo-en-uno con toggles por función (backlog).
13. En cada tarjeta de asistente: indicador configurado/pendiente/error + % (backlog, usuario lo reclamó después).
14. Botón "Test" al configurar en vez de solo "Finalizar" (LLM, email, todo lo similar).
15. NUNCA tipear opciones fijas: siempre lista desplegable/selección (ej. modelo LLM) — regla para todo.
16. Wizard General no debe borrar/reemplazar usuario admin: agregar, no borrar.
17. Tutoriales de wizards 100% para dummies paso a paso (Google verification, GSC service account, LinkedIn, corrector gramatical, investigación/citas, CRM genérico).
18. Test de conexión que realmente testee (LLM) y traer modelos disponibles para elegir al configurar.
19. Configuración de LinkedIn: botones copiar que funcionen; Member vs Community (2 apps).

### V3 — Email
20. Config de email consolidada y clara: 2 canales (interno transaccional / mailing). Reteia Mailing NUNCA mezclado con "email" — es servicio de mailing tipo Mailchimp, bajo Marketing.
21. Proveedores de email = correo de trabajo del panel (transaccional), no marketing.
22. Alerta: nunca SMTP para envío masivo (bloquean la cuenta).
23. Test de envío con botón Test en vez de Finalizar.
24. DNS: SPF único combinado (esmsv + google), DKIM, DMARC — verificado.
25. Reteia Mailing (enviosimple marca blanca): integración API, ABM, listas, campañas, webhooks, borrado de contactos previo, limpieza tenant Comway (excepto info y sierra), log de errores activo.

### V4 — Redes sociales
26. LinkedIn: integración completa con las 2 apps (Member 775p880g7w0nr0 / Community 77kyq3yaxbi0u5), callbacks correctos (sin IP hardcodeada), multi-cuenta (empresa + personales, ABM).
27. Instagram: imagen y video (reels), incluido flujo de pago/promoción.
28. X, Facebook, Google Business (Business Profile APIs actuales), TikTok, Pinterest.
29. Ventana única "Lanzar": crear contenido una vez y seleccionar con tilde a dónde se dispara (todas las redes + blog + email), con scheduler.
30. Inbox unificado con fetchers reales por red.
31. Multi-cuenta por tenant (cada tenant maneja sus cuentas).

### V5 — LLM / IA
32. Acceso a configuración de LLM sin "Acceso denegado" (403 por permisos faltantes).
33. Ollama (CT 2002) con routing por alias + OpenRouter (key del usuario) con fallback.
34. Test de conexión real al configurar + modelos en desplegable (ver 15/18).

### V6 — Contenido / SEO / assets
35. Editor SEO UI (posicionamiento por UI como se hizo con Comway).
36. Subida de imágenes desde browser con tamaño máximo en TODOS lados (no saturar el server); imágenes y video para posts.
37. Carga de info de empresa: PDF/Excel/Word/Google Drive (knowledge).
38. Mejorar pantalla "Lanzar" como base del diseño.
39. Blog: subida de notas del blog a la página web.

### V7 — Seguridad / auth
40. 2FA: error "Código incorrecto… Te quedan 1 intento" tras código válido recién creado.
41. Sesión: usuario info@comway.com.ar no entraba tras wizard (relacionado con 16).
42. Permisos: usuarios normales con "acceso denegado" en muchos lados (seed RBAC).

### V8 — Web comway.com.ar (sitio Astro, sin deploy)
43. Páginas 404 (`/camaras-seguridad` y otras) — corregir local; deploy requiere confirmación.
44. Imágenes cortadas / diseño del sitio (regresión reportada).
45. Links y teléfonos normalizados; redes sociales correctas.

## Excluidos por decisión explícita del usuario
- ⏸️ Plantilla de mailing (logos, whatsapp, redes) — "dejamos en pausa esto".
- ⏸️ Guía antispam — "dejamos en pausa esto".
- 🚫 Deploy a GoDaddy sin confirmación. 🚫 Commits git sin confirmación.
- ❌ Georreferenciación en cualquier texto del panel/doc.

## Fase 1 — Verificación (swarm explore, 8 agentes V1–V8)
Cada agente marca ✅/🟡/❌ con evidencia (archivo:línea o test) por cada ítem de su cluster.

## Fase 2 — Cierre de brechas (swarm coder)
Solo ítems ❌/🟡. Contratos por dominio de archivos exclusivos.

## Fase 3 — Cierre
Suite completa verde → restart servicio → smoke → informe al usuario.
