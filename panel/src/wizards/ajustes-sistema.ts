/**
 * ajustes-sistema.ts - Wizard de configuración de la app (ajustes del
 * sistema).
 *
 * Asistente que explica en criollo los ajustes funcionales del panel que
 * viven en el hub de configuración (Configuración de la app): la URL pública
 * del panel, la dirección de notificaciones y Ollama local (URL, modelo
 * default y modelo de embeddings). Persiste cada valor con setAppSetting solo
 * cuando el paso trae un valor no vacío (ausencia o vacío = no tocar), con
 * las mismas claves que lee el formulario real de Configuración de la app
 * (/admin/app-settings/save en index.ts). La clave de Ollama (secreto) no se
 * carga acá: se sigue cargando en el hub. Guías: docs/guides/SERVER_SETTINGS.md
 * y docs/guides/GENERAL_SETUP.md.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { setAppSetting } from '../db';

/**
 * @summary Claves app_settings gestionadas por este wizard, en el orden en
 * que applyAjustesSistemaSave las persiste. Son las mismas claves del
 * formulario real de Configuración de la app (src/views.ts
 * appSettingsFormHtml / POST /admin/app-settings/save): panel_url y
 * notification_email_to/notification_email_from vienen del grupo "Panel y
 * sitio"/"Notificaciones", y las claves ollama_* del grupo "Ollama".
 */
export const AJUSTES_SISTEMA_KEYS: readonly string[] = [
  'panel_url',
  'notification_email_to',
  'notification_email_from',
  'ollama_url',
  'ollama_model',
  'ollama_embed_model',
];

/**
 * Campos del paso "panel". Declarados fuera del render porque el handler POST
 * corre parseStepFields solo cuando el paso tiene `fields`.
 */
const PANEL_FIELDS: WizardField[] = [
  {
    name: 'panel_url',
    label: 'URL del panel',
    type: 'url',
    placeholder: 'https://tu-panel.ejemplo.com',
    help: 'La dirección pública con la que entran los usuarios y con la que el panel arma enlaces (emails, vistas de cliente). Dejalo vacío para no cambiarlo. <a href="/admin/docs/guides/SERVER_SETTINGS.md" target="_blank" rel="noopener">Guía del servidor →</a>',
  },
];

/**
 * Campos del paso "notificaciones".
 */
const NOTIFICACIONES_FIELDS: WizardField[] = [
  {
    name: 'notification_email_to',
    label: 'Email destino por defecto',
    type: 'email',
    placeholder: 'admin@example.com',
    help: 'A esta casilla llegan los avisos del panel cuando el área no tiene responsables asignados. Dejalo vacío para no cambiarlo.',
  },
  {
    name: 'notification_email_from',
    label: 'Email remitente por defecto',
    type: 'email',
    placeholder: 'panel@example.com',
    help: 'La casilla que aparece como remitente de los emails que manda el panel. Dejalo vacío para no cambiarlo. <a href="/admin/docs/guides/GENERAL_SETUP.md" target="_blank" rel="noopener">Guía de configuración inicial →</a>',
  },
];

/**
 * Campos del paso "ollama". La clave de Ollama es un secreto: sigue cargándose
 * en el hub de configuración, no en este asistente.
 */
const OLLAMA_FIELDS: WizardField[] = [
  {
    name: 'ollama_url',
    label: 'URL de Ollama',
    type: 'url',
    placeholder: 'http://localhost:11434',
    help: 'Dirección del servidor Ollama. Corre en tu servidor o red: sin costo por llamada y sin que los datos salgan de tu máquina. Dejalo vacío para no cambiarlo.',
  },
  {
    name: 'ollama_model',
    label: 'Modelo default',
    type: 'text',
    placeholder: 'comway-default',
    help: 'Modelo que usa el panel para los textos cuando corresponde. Dejalo vacío para no cambiarlo.',
  },
  {
    name: 'ollama_embed_model',
    label: 'Modelo de embeddings',
    type: 'text',
    placeholder: 'bge-m3',
    help: 'Modelo con el que se generan los embeddings automáticos de la base de conocimiento cuando hay un LLM de Ollama activo. Dejalo vacío para no cambiarlo.',
  },
];

/**
 * applyAjustesSistemaSave - Persiste los ajustes de la app cargados.
 *
 * Contrato: cada campo con un valor de texto no vacío se guarda con
 * setAppSetting bajo su misma clave app_settings; ausencia o string vacío =
 * el paso no trajo valor para ese campo: no tocar. Los campos que no aparecen
 * en AjustES_SISTEMA_KEYS se ignoran. Devuelve la lista de claves
 * efectivamente guardadas.
 *
 * @param body - Datos del wizard (ya normalizados o crudos del POST).
 * @returns Claves persistidas en esta corrida.
 */
export function applyAjustesSistemaSave(body: Record<string, any>): string[] {
  const applied: string[] = [];
  for (const key of AJUSTES_SISTEMA_KEYS) {
    const raw = body[key];
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!value) continue;
    setAppSetting(key, value);
    applied.push(key);
  }
  return applied;
}

/**
 * ajustesSistemaWizard - Configuración guiada de la app.
 *
 * Cuatro pasos: URL del panel, dirección de notificaciones, Ollama local y
 * cierre honesto con lo que quedó guardado. Todo se sigue pudiendo ajustar
 * después en Configuración de la app; los campos vacíos no tocan lo que ya
 * esté configurado.
 */
export const ajustesSistemaWizard: Wizard = {
  id: 'ajustes-sistema',
  title: 'Configuración de la app',
  description: 'Ajustá los datos funcionales del panel: la URL pública con la que entran los usuarios, la casilla que recibe las notificaciones y Ollama local, la IA que corre en tu servidor sin costo por llamada.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  doneUrl: '/admin/settings-panel#hub-app-settings',
  steps: [
    {
      id: 'panel',
      title: 'URL del panel',
      intro: 'Es la dirección pública de tu panel: la usan los usuarios para entrar y la usa el panel para armar los enlaces de los emails y las vistas de cliente.',
      fields: PANEL_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', '¿Qué cambia con esto?', 'Si la URL está mal, los enlaces de los emails y de las vistas de cliente llevan a un sitio que no existe. Si todavía no tenés un dominio propio, dejá el valor que venga y volvé después: nada se rompe.')}
        ${infoBox('tip', '¿Dónde queda después?', 'Todo este ajuste vive en <a href="/admin/settings-panel#hub-app-settings">Configuración de la app</a>, donde podés corregirlo cuando quieras. <a href="/admin/docs/guides/SERVER_SETTINGS.md" target="_blank" rel="noopener">Guía del servidor →</a>')}
        ${renderWizardFields(PANEL_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'notificaciones',
      title: 'Dirección de notificaciones',
      intro: 'El panel avisa por email cuando pasa algo importante: elegí a qué casilla llegan esos avisos y con qué remitente salen.',
      fields: NOTIFICACIONES_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Cuándo se usa', 'Los avisos llegan a la casilla destino cuando un área no tiene responsables asignados; el remitente es lo que ve quien recibe el email. Si dejás alguno vacío, queda como está hoy.')}
        ${infoBox('tip', 'Más ayuda', '<a href="/admin/docs/guides/GENERAL_SETUP.md" target="_blank" rel="noopener">Guía de configuración inicial →</a>')}
        ${renderWizardFields(NOTIFICACIONES_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'ollama',
      title: 'Ollama local',
      intro: 'Ollama es la IA que corre en tu propio servidor o red: sin costo por llamada y sin que tus datos salgan de tu máquina. Acá ajustás cómo la encuentra el panel.',
      fields: OLLAMA_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${infoBox('info', 'Qué se configura', 'La URL donde corre Ollama, el modelo default para los textos y el modelo de embeddings, que es el que usa la base de conocimiento para buscar contenido similar de forma automática. Si Ollama corre en la misma máquina que el panel, la URL típica es <code>http://localhost:11434</code>.')}
        ${infoBox('warning', 'La clave de Ollama no va acá', 'Si tu servidor Ollama pide clave, cargala como corresponde en <a href="/admin/settings-panel#hub-app-settings">Configuración de la app</a>: este asistente no toca secretos. Los campos vacíos no cambian lo que ya esté configurado.')}
        ${renderWizardFields(OLLAMA_FIELDS, ctx.data)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedó la configuración de la app.',
      render: (ctx: WizardStepContext) => {
        const all = [...PANEL_FIELDS, ...NOTIFICACIONES_FIELDS, ...OLLAMA_FIELDS];
        const saved = all.filter((f) => typeof ctx.data[f.name] === 'string' && ctx.data[f.name].trim() !== '');
        if (!saved.length) {
          return infoBox('warning', 'Sin cambios', 'No cargaste ningún valor: al finalizar no se toca nada y la configuración queda exactamente como estaba. Podés repetir este asistente cuando quieras.');
        }
        const rows = saved.map((f) => `<li><strong>${f.label}</strong> (<code>${f.name}</code>)</li>`).join('');
        return `
          ${infoBox('success', 'Ajustes guardados', `<p>Al finalizar se guardan estos campos:</p><ul>${rows}</ul>`)}
          <p>Los valores anteriores de los campos que dejaste vacíos quedan como estaban. Todo sigue ajustable en <a href="/admin/settings-panel#hub-app-settings">Configuración de la app</a>.</p>
        `;
      },
    },
  ],
};
