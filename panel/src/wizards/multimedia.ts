/**
 * multimedia.ts - Wizard de configuración de proveedores multimedia de IA.
 *
 * Asistente que guía la configuración de los proveedores de imágenes, videos
 * y audio, y activa con toggles opt-in las dos funciones premium del grupo
 * 'ia' de modules.ts relacionadas (video_generation, ai_image_editor) usando
 * el mismo mecanismo de feature_overrides que Módulos (setFeatureOverride).
 * Las páginas de proveedores (/admin/image-configs, /admin/video-configs,
 * /admin/audio-configs) no son feature-gated: se configuran con permiso de
 * edición, y los toggles habilitan las funciones que las usan.
 *
 * Los pasos embeben un tutorial corto renderizado con renderTutorialPanel
 * (credential-tutorials.ts), el mismo componente que usan
 * credentialTutorialPanel()/serviceTutorialPanel().
 *
 * The coordinator wires applyMultimediaSave into applyWizardSave.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardField, WizardStepContext } from '../wizard-framework';
import { infoBox, renderWizardFields } from '../wizard-framework';
import { renderTutorialPanel, type CredentialTutorial } from './credential-tutorials';
import { MODULES_BY_FEATURE } from '../modules';
import { setFeatureOverride } from '../db';

/**
 * @summary Las funciones togglables gestionadas por este wizard (grupo 'ia'
 * de modules.ts). Las dos son premium: sin la entrada correspondiente en la
 * licencia, el override no las prende (resolution order en modules.ts).
 */
export const MULTIMEDIA_MODULES: ReadonlyArray<{ feature: string; guide: string; page: string }> = [
  { feature: 'ai_image_editor', guide: 'IMAGE_AI_SETUP.md', page: '/admin/image-configs' },
  { feature: 'video_generation', guide: 'VIDEO_AI_SETUP.md', page: '/admin/video-configs' },
];

/**
 * @summary Feature names in applyWizardSave order (single source for the save
 * case in index.ts).
 */
export const MULTIMEDIA_FEATURES: readonly string[] = MULTIMEDIA_MODULES.map((m) => m.feature);

/**
 * Campos declarados fuera del render porque el handler POST corre
 * parseStepFields solo cuando el paso tiene `fields` (así el checkbox
 * desmarcado llega como `false`, no como ausencia). Los nombres de campo son
 * los feature names: el save los persiste directo con setFeatureOverride, sin
 * mapping extra.
 */
const IMAGENES_FIELDS: WizardField[] = MULTIMEDIA_MODULES.filter(({ feature }) => feature === 'ai_image_editor').map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Función premium: necesita que tu licencia la incluya. Los proveedores se configuran en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

const VIDEOS_FIELDS: WizardField[] = MULTIMEDIA_MODULES.filter(({ feature }) => feature === 'video_generation').map(({ feature, guide, page }) => {
  const mod = MODULES_BY_FEATURE.get(feature);
  return {
    name: feature,
    label: mod?.label ?? feature,
    type: 'checkbox',
    placeholder: `Activar ${mod?.label ?? feature}`,
    help: `${mod?.description ?? ''} Función premium: necesita que tu licencia la incluya. Los proveedores se configuran en <a href="${page}">${page}</a>. <a href="/admin/docs/guides/${guide}" target="_blank" rel="noopener">Guía paso a paso →</a>`,
  };
});

/**
 * @summary Local tutorial for the "imagenes" step, rendered through the
 * shared renderTutorialPanel component.
 */
const IMAGENES_TUTORIAL: CredentialTutorial = {
  id: 'multimedia-imagenes',
  platform: 'Imágenes con IA',
  panelTitle: 'Cómo configurar las imágenes',
  summary: 'Las imágenes con IA tienen dos piezas: los proveedores (las cuentas de las APIs de imagen que el panel usa) y las funciones que los consumen (generación desde el creador y el editor de imágenes).',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/IMAGE_AI_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Cargá los proveedores de imagen',
      detail: 'Entrá a <strong><a href="/admin/image-configs">/admin/image-configs</a></strong> y agregá al menos un proveedor con su API key. Podés tener varios y elegir cuál queda por defecto; el botón de prueba te confirma que la key funciona.',
    },
    {
      title: 'PASO 2 — Activá el editor de imágenes con IA',
      detail: 'Marcá el toggle de abajo para prender el <strong>editor de imágenes con IA</strong> (función premium): retocá y adaptá imágenes con instrucciones en lenguaje simple desde <a href="/admin/image-editor">/admin/image-editor</a>.',
    },
    {
      title: 'PASO 3 — Generá tu primera imagen',
      detail: 'Con el proveedor activo, la generación de imágenes ya está disponible en el creador de contenido y en <a href="/admin/generate-image">/admin/generate-image</a>. Seguí la guía de generación para los parámetros.',
    },
  ],
  pitfalls: [
    'Cada proveedor cobra por su cuenta: controlá los límites y costos de tu API key en el portal del proveedor.',
    'Si la generación falla con error de proveedor, revisá la key y el saldo de la cuenta antes de tocar otra cosa.',
    'La key se guarda cifrada en el panel: al editar un proveedor existente, volvé a cargarla solo si la cambiaste.',
  ],
};

const VIDEOS_TUTORIAL: CredentialTutorial = {
  id: 'multimedia-videos',
  platform: 'Videos con IA',
  panelTitle: 'Cómo configurar los videos',
  summary: 'La generación de videos promocionales con IA se apoya en proveedores de video configurables y es una función premium del panel.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/VIDEO_AI_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Cargá los proveedores de video',
      detail: 'Entrá a <strong><a href="/admin/video-configs">/admin/video-configs</a></strong> y configurá al menos un proveedor de video con sus credenciales. Como con las imágenes, podés tener varios y marcar uno por defecto, y hay botón de prueba.',
    },
    {
      title: 'PASO 2 — Activá la función de videos con IA',
      detail: 'Marcá el toggle de abajo para prender la <strong>generación de videos con IA</strong> (función premium). Sin el toggle, las rutas de video del panel muestran el aviso de función desactivada.',
    },
    {
      title: 'PASO 3 — Generá tu primer video',
      detail: 'Con proveedor y función activos, entrá a <a href="/admin/video">/admin/video</a> y pedí el video: el trabajo se encola y te avisa cuando está listo. La guía de generación explica parámetros y límites.',
    },
  ],
  pitfalls: [
    'Los videos tardan: el trabajo corre en segundo plano, no cierres la sesión esperando el resultado en pantalla.',
    'La generación de video suele ser lo más caro de las APIs de IA: probá con clips cortos antes de producir en serio.',
    'Si un job queda fallado, el error queda registrado en el detalle del trabajo: leelo antes de reintentar.',
  ],
};

const AUDIO_TUTORIAL: CredentialTutorial = {
  id: 'multimedia-audio',
  platform: 'Audio con IA',
  panelTitle: 'Cómo configurar el audio',
  summary: 'Los proveedores de audio (voces y sonido) se configuran en su propia pantalla y quedan disponibles para las funciones que los usan, sin toggle propio.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/AUDIO_AI_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Cargá los proveedores de audio',
      detail: 'Entrá a <strong><a href="/admin/audio-configs">/admin/audio-configs</a></strong> y agregá los proveedores de audio que uses con sus credenciales. Al igual que los demás, podés tener varios, elegir el default y probar la conexión.',
    },
    {
      title: 'PASO 2 — Probá la conexión',
      detail: 'Usá el botón de prueba de cada proveedor para confirmar que la credencial funciona antes de usarlo en producción.',
    },
  ],
  pitfalls: [
    'El audio no tiene función premium asociada en Módulos: se configura y se usa directo desde las pantallas que lo consumen.',
    'Las voces con IA tienen términos de uso propios de cada proveedor: revisalos antes de publicar contenido con ellas.',
  ],
};

/** @summary Boolean check tolerant to wizard_progress string round-trips. */
function isOn(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

/**
 * applyMultimediaSave - Persiste los toggles multimedia en feature_overrides.
 *
 * Cada feature presente como boolean en el body se guarda con
 * setFeatureOverride (mismo mecanismo que Módulos); ausencia = el paso no
 * participó de esta corrida: no tocar. Devuelve la lista de features que se
 * guardaron, en el orden del contrato MULTIMEDIA_FEATURES.
 *
 * @param body - Submitted wizard data (ya normalizada por parseStepFields).
 * @returns Features que quedaron persistidas en esta corrida.
 */
export function applyMultimediaSave(body: Record<string, unknown>): string[] {
  const saved: string[] = [];
  for (const feature of MULTIMEDIA_FEATURES) {
    if (typeof body[feature] === 'boolean') {
      setFeatureOverride(feature, body[feature] as boolean, undefined);
      saved.push(feature);
    }
  }
  return saved;
}

/**
 * multimediaWizard - Configuración guiada de proveedores de imagen, video y
 * audio, con activación opt-in de las funciones premium relacionadas.
 *
 * Cuatro pasos: imágenes (toggle + proveedores), videos (toggle +
 * proveedores), audio (proveedores, sin toggle) y cierre honesto con el
 * estado que queda.
 */
export const multimediaWizard: Wizard = {
  id: 'multimedia',
  title: 'Multimedia con IA',
  description: 'Configurá los proveedores de imágenes, videos y audio, y activá las funciones opt-in que los usan: generación y edición de imágenes y videos con IA. Cada paso con su guía paso a paso.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2.18"/><path d="M7 2v20"/><path d="M17 2v20"/><path d="M2 12h20"/><path d="M2 7h5"/><path d="M2 17h5"/><path d="M17 17h5"/><path d="M17 7h5"/></svg>',
  doneUrl: '/admin/image-configs',
  steps: [
    {
      id: 'imagenes',
      title: 'Imágenes',
      intro: 'Proveedores de imagen y función de edición con IA. La generación de imágenes del creador usa los mismos proveedores.',
      fields: IMAGENES_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(IMAGENES_TUTORIAL)}
        ${infoBox('info', 'Dónde se configura', `
          <ul>
            <li><strong>Proveedores de imagen</strong>: <a href="/admin/image-configs">/admin/image-configs</a>.</li>
            <li><strong>Generar imagen</strong>: <a href="/admin/generate-image">/admin/generate-image</a> (necesita un proveedor activo).</li>
            <li><strong>Editor con IA</strong>: <a href="/admin/image-editor">/admin/image-editor</a> (necesita el toggle de abajo y licencia premium).</li>
          </ul>
        `)}
        ${renderWizardFields(IMAGENES_FIELDS, ctx.data)}
        <p><a href="/admin/docs/guides/GENERATE_IMAGE.md" target="_blank" rel="noopener">Guía de generación de imágenes →</a></p>
      `,
    },
    {
      id: 'videos',
      title: 'Videos',
      intro: 'Proveedores de video y función de generación de videos promocionales con IA (premium).',
      fields: VIDEOS_FIELDS,
      render: (ctx: WizardStepContext) => `
        ${renderTutorialPanel(VIDEOS_TUTORIAL)}
        ${infoBox('info', 'Dónde se configura', `
          <ul>
            <li><strong>Proveedores de video</strong>: <a href="/admin/video-configs">/admin/video-configs</a>.</li>
            <li><strong>Generar video</strong>: <a href="/admin/video">/admin/video</a> (necesita proveedor activo y el toggle de abajo).</li>
          </ul>
        `)}
        ${renderWizardFields(VIDEOS_FIELDS, ctx.data)}
        <p><a href="/admin/docs/guides/GENERATE_VIDEO.md" target="_blank" rel="noopener">Guía de generación de videos →</a></p>
      `,
    },
    {
      id: 'audio',
      title: 'Audio',
      intro: 'Proveedores de audio (voces y sonido). No tiene toggle propio: se configura y se usa desde las pantallas que lo consumen.',
      render: () => `
        ${renderTutorialPanel(AUDIO_TUTORIAL)}
        ${infoBox('info', 'Dónde se configura', `
          <ul>
            <li><strong>Proveedores de audio</strong>: <a href="/admin/audio-configs">/admin/audio-configs</a>.</li>
          </ul>
        `)}
      `,
    },
    {
      id: 'finalizar',
      title: 'Listo',
      intro: 'Así quedó la configuración multimedia.',
      render: (ctx: WizardStepContext) => {
        const allFields = [...IMAGENES_FIELDS, ...VIDEOS_FIELDS];
        const touched = allFields.some((f) => ctx.data[f.name] !== undefined);
        if (!touched) {
          return infoBox('warning', 'Sin cambios', 'No participaron los pasos de funciones: al finalizar no se toca ningún toggle y todo queda como estaba. Los proveedores se configuran igual desde sus pantallas. Podés repetir este asistente cuando quieras.');
        }
        const on = allFields.filter((f) => isOn(ctx.data[f.name]));
        const off = allFields.filter((f) => !isOn(ctx.data[f.name]));
        const row = (f: WizardField) => {
          const mod = MODULES_BY_FEATURE.get(f.name);
          return `<li><strong>${f.label}</strong>${mod ? ` — ${mod.description}` : ''}</li>`;
        };
        return `
          ${on.length ? infoBox('success', 'Funciones activadas', `<ul>${on.map(row).join('')}</ul>`) : ''}
          ${off.length ? infoBox('info', 'Quedaron apagadas', `<ul>${off.map(row).join('')}</ul>`) : ''}
          <p>Recordá: las dos funciones son premium; sin la entrada en la licencia el toggle no las prende. Después podés ajustarlas desde <a href="/admin/modules">Módulos</a> o volviendo a este asistente.</p>
        `;
      },
    },
  ],
};
