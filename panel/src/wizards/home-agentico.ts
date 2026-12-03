/**
 * home-agentico.ts - Wizard de activación del home agéntico (CW-138, H5).
 *
 * Asistente opt-in que activa el módulo `home_agentico` (flag default-OFF),
 * opcionalmente prende el brief de cada mañana (home_brief_enabled + hora) y
 * muestra cómo conectar cuentas, probar el chat embebido y regenerar el brief.
 * El flag y los settings se persisten en applyWizardSave al finalizar.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields, stepList } from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * Campos del paso "activar". Declarados fuera del render porque el handler
 * POST del wizard corre parseStepFields solo cuando el paso tiene `fields`
 * (así el checkbox desmarcado llega como `false`, no como ausencia).
 */
const ACTIVAR_FIELDS: WizardField[] = [
  {
    name: 'home_agentico_enabled',
    label: 'Activar el home agéntico',
    type: 'checkbox',
    // El asistente existe para activar: el checkbox viene marcado por defecto.
    value: true,
    placeholder: 'Activar el home agéntico (recomendado)',
    help: 'Si lo desmarcás, el módulo queda apagado y la ruta /admin/home muestra solo la invitación a activarlo.',
  },
  {
    name: 'home_brief_enabled',
    label: 'Brief de cada mañana',
    type: 'checkbox',
    placeholder: 'Generar un brief automático cada mañana',
    help: 'Resumen proactivo del día: alertas, cuentas con problema, pendientes y próximas publicaciones. Determinístico, sin costo de LLM.',
  },
  {
    name: 'home_brief_hour',
    label: 'Hora del brief (0-23)',
    type: 'number',
    value: 8,
    placeholder: '8',
    help: 'Hora local del panel (panel_timezone) a la que se genera el brief. Si el paso ya pasó, se genera en el próximo tick.',
  },
];

/**
 * homeAgenticoWizard - Guided activation of the agentic home module.
 *
 * Five steps: qué es y activación (con tutorial embebido), conexión de
 * cuentas, prueba del chat, configuración del brief y cierre con accesos.
 * Todo es opt-in: finalizar sin activar deja el panel exactamente como estaba.
 */
export const homeAgenticoWizard: Wizard = {
  id: 'home-agentico',
  title: 'Home agéntico',
  description: 'Activá el asistente del home: tarjetas de estado, chat para preguntarle al panel y un brief de cada mañana.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>',
  steps: [
    {
      id: 'activar',
      title: 'Qué es y activación',
      intro: 'El home agéntico convierte la portada del panel en un centro de comando: tarjetas con el estado de tus cuentas y un asistente que responde preguntas usando tus datos reales.',
      fields: ACTIVAR_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${serviceTutorialPanel('home-agentico')}
        ${infoBox('info', 'Qué vas a obtener', `
          <ul>
            <li><strong>Tarjetas de estado</strong>: publicaciones de hoy, cuentas con problema y próximas salidas, una por módulo activo.</li>
            <li><strong>Chat embebido</strong>: preguntale al panel en lenguaje natural; ejecuta herramientas de solo lectura y propone acciones con tu aprobación.</li>
            <li><strong>Brief de cada mañana</strong> (opcional): un resumen proactivo generado a la hora que elijas.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Todo opt-in', 'El módulo viene apagado por defecto. Si finalizás sin activar, nada cambia: la portada sigue igual y el chat no se expone.')}
        ${renderWizardFields(ACTIVAR_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'conectar',
      title: 'Conectar cuentas',
      intro: 'El asistente solo puede responder con datos de cuentas ya conectadas. Conectá al menos una para sacarle provecho.',
      render: () => `
        ${infoBox('info', 'Qué conectar', `
          <p>El chat lee estado de redes, calendario de publicaciones, inbox y CRM (si está activo). Sin cuentas conectadas el asistente responde, pero con pocas tarjetas y poco contexto.</p>
        `)}
        ${stepList([
          'Conectá tus redes sociales desde <a href="/admin/wizards">Asistentes de configuración</a> (hay uno por red).',
          'Si usás CRM, activalo desde el asistente correspondiente para que aparezca la tarjeta de leads.',
          'El inbox social viene activado por defecto: alimenta la tarjeta de pendientes y la bandeja.',
        ])}
        <p>Podés volver a este asistente cuando quieras; la activación quedó guardada.</p>
      `,
    },
    {
      id: 'probar',
      title: 'Probar el chat',
      intro: 'Enviale un mensaje de prueba al asistente y mirá cómo responde en vivo.',
      render: () => `
        ${infoBox('info', 'Mensaje de ejemplo', 'El botón de abajo envía una pregunta real al chat del home y muestra la respuesta cruda del servidor. El chat completo, con tarjetas y formato, vive en <a href="/admin/home">/admin/home</a>.')}
        <p>
          <button type="button" id="home-agentico-test-btn" class="secondary">Enviar mensaje de prueba</button>
        </p>
        <pre id="home-agentico-test-out" aria-live="polite" style="white-space:pre-wrap;background:var(--bg-secondary, #f4f4f5);color:var(--text-primary, #18181b);padding:12px;border-radius:8px;min-height:3em;"></pre>
        <script>
          (function () {
            var btn = document.getElementById('home-agentico-test-btn');
            var out = document.getElementById('home-agentico-test-out');
            var csrfMatch = document.cookie.match(/csrf_token=([^;]+)/);
            var csrfToken = csrfMatch ? decodeURIComponent(csrfMatch[1]) : '';
            btn.addEventListener('click', async function () {
              out.textContent = 'Enviando mensaje de prueba…';
              try {
                var res = await fetch('/admin/home/chat', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
                  body: JSON.stringify({ message: '¿Cómo están mis publicaciones de hoy?' }),
                });
                if (res.status === 404) {
                  out.textContent = 'El home agéntico todavía no está activo en esta instalación. No pasa nada: finalizá el asistente con el checkbox de activación marcado y vas a poder probarlo desde /admin/home.';
                  return;
                }
                if (res.status === 429) {
                  out.textContent = 'Llegaste al límite de mensajes por minuto. Esperá un instante y reintentá.';
                  return;
                }
                if (!res.ok) {
                  out.textContent = 'El servidor respondió con error ' + res.status + '. Revisá los logs del panel.';
                  return;
                }
                var text = await res.text();
                out.textContent = 'Respuesta recibida (eventos en bruto):\n\n' + text;
              } catch (err) {
                out.textContent = 'No se pudo conectar: ' + (err && err.message ? err.message : err);
              }
            });
          })();
        </script>
      `,
    },
    {
      id: 'brief',
      title: 'Brief de cada mañana',
      intro: 'El brief es un resumen proactivo del día: qué salió, qué necesita atención y qué viene. Se genera solo a la hora que elegiste en el primer paso.',
      render: () => `
        ${infoBox('info', 'Cómo se genera', 'El brief se arma con las mismas herramientas de solo lectura del chat (estado de cuentas, pendientes, próximas publicaciones). Es determinístico: no usa LLM, no tiene costo y siempre muestra de dónde salió cada dato.')}
        ${infoBox('tip', 'Regeneración manual', 'Desde la portada del home podés regenerarlo cuando quieras con el botón «Regenerar brief». El próximo paso te deja un acceso directo.')}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Revisá lo que quedó configurado y entrá al home agéntico.',
      render: (ctx: WizardStepContext) => {
        const activar = ctx.data.home_agentico_enabled === true || ctx.data.home_agentico_enabled === '1' || ctx.data.home_agentico_enabled === 'true' || ctx.data.home_agentico_enabled === undefined;
        const briefOn = ctx.data.home_brief_enabled === true || ctx.data.home_brief_enabled === '1' || ctx.data.home_brief_enabled === 'true';
        const hour = Number(ctx.data.home_brief_hour);
        const hourLabel = Number.isFinite(hour) && ctx.data.home_brief_hour !== undefined && ctx.data.home_brief_hour !== '' ? `${hour}:00` : '8:00';
        return `
          ${activar
            ? infoBox('success', 'Home agéntico activado', `Al finalizar, el módulo queda prendido y la portada <a href="/admin/home">/admin/home</a> muestra las tarjetas y el chat.${briefOn ? ` El brief se generará todos los días a las ${hourLabel} (hora local del panel).` : ' El brief matinal quedó apagado: podés prenderlo cuando quieras desde la portada o volviendo a este asistente.'}`)
            : infoBox('warning', 'Quedó desactivado', 'Desmarcaste la activación: nada cambió. La portada sigue como siempre y el chat no se expone. Podés repetir este asistente cuando quieras.')}
          <p><a class="btn" href="/admin/home">Ir al home agéntico</a></p>
        `;
      },
    },
  ],
};
