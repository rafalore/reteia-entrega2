/**
 * prompts.ts - Master prompts configuration wizard
 *
 * Defines the wizard that lets administrators customize the system-level AI prompts
 * used for text, image, video, and audio generation across the Reteia panel.
 * The wizard reuses a helper factory to keep each prompt step consistent and to
 * inject variable tags and examples into the configuration UI.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Wizard, WizardStepContext } from '../wizard-framework';
import {
  infoBox, officialLink, renderWizardFields, variableTag, codeBlock
} from '../wizard-framework';
import { serviceTutorialPanel } from './service-tutorials';

/**
 * promptIntro - Render an informational box explaining a single prompt's purpose.
 * @param name - Display name of the prompt being documented.
 * @param purpose - Short explanation of what the prompt controls.
 * @returns HTML string for the wizard info box.
 */
function promptIntro(name: string, purpose: string): string {
  return infoBox('info', `¿Para qué sirve ${name}?`, purpose);
}

/**
 * variablesBox - Render a tip box listing the variables available to a prompt.
 * @param names - Array of variable names that can be interpolated into the prompt.
 * @returns HTML string for the wizard tip box.
 */
function variablesBox(names: string[]): string {
  return infoBox('tip', 'Variables disponibles', names.map(n => variableTag(n)).join(' '));
}

/**
 * promptExample - Render a collapsible code block showing an example prompt.
 * @param name - Display name of the prompt.
 * @param content - Example prompt content to display inside the code block.
 * @returns HTML string for the collapsible details element.
 */
function promptExample(name: string, content: string): string {
  return `
    <details class="wizard-details">
      <summary>Ejemplo de ${name}</summary>
      ${codeBlock(content)}
    </details>
  `;
}

/**
 * promptStep - Factory that builds a single skippable wizard step for a master prompt.
 * @param id - Unique identifier for the prompt step; used as a prefix for the form field name.
 * @param title - Human-readable title shown in the wizard step header.
 * @param purpose - Short description of what the prompt controls.
 * @param variables - Variable names available for substitution inside the prompt content.
 * @param example - Default prompt text shown when no saved value exists.
 * @returns A wizard step object ready to be added to the prompts wizard.
 */
function promptStep(id: string, title: string, purpose: string, variables: string[], example: string): Wizard['steps'][number] {
  return {
    id,
    title,
    skippable: true,
    render: (ctx: WizardStepContext) => `
      ${infoBox('info', `¿Para qué sirve ${title}?`, purpose)}
      ${variablesBox(variables)}
      ${infoBox('tip', 'Cómo escribir buenas instrucciones', `
        <ul>
          <li>Sé específico: definí tono, formato, longitud y qué evitar.</li>
          <li>Usá las variables con <code>{{nombre}}</code> para que el prompt se adapte a la marca.</li>
          <li>Incluí ejemplos concretos cuando sea posible.</li>
          <li>Revisá el resultado con contenido real y ajustá el prompt.</li>
        </ul>
      `)}
      ${renderWizardFields([
        // Persisted value takes precedence; fall back to the shipped example prompt on first run.
        { name: `prompt_${id}_content`, label: `Contenido del prompt`, type: 'textarea', value: ctx.data[`prompt_${id}_content`] || example, rows: 12, required: true },
      ], ctx.data)}
      ${promptExample(title, example)}
    `,
  };
}

/**
 * promptsWizard - Interactive wizard for configuring master AI prompts.
 * @returns Wizard object consumed by the wizard framework to render the prompts setup UI.
 */
export const promptsWizard: Wizard = {
  id: 'prompts',
  title: 'Prompts maestros',
  description: 'Configurá los prompts que guían la generación de texto, imágenes, video y audio de tu marca.',
  icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
  steps: [
    {
      id: 'intro',
      title: 'Qué son los prompts maestros',
      intro: 'Son instrucciones base que le dicen a la IA cómo comportarse al generar contenido para tu marca.',
      render: () => `
        ${serviceTutorialPanel('prompts')}
        ${infoBox('info', 'Seis prompts maestros', `
          <ul>
            <li><strong>system_master</strong>: personalidad general del sistema.</li>
            <li><strong>community_master</strong>: adaptación de contenido a redes sociales.</li>
            <li><strong>image_master</strong>: generación de imágenes alineadas con la marca.</li>
            <li><strong>image_edit_master</strong>: edición / img2img de imágenes.</li>
            <li><strong>video_master</strong>: generación de video.</li>
            <li><strong>audio_master</strong>: generación de audio, música y efectos.</li>
          </ul>
        `)}
        ${infoBox('tip', 'Consejo rápido', 'No es necesario rellenarlos todos en este momento. Podés saltar los que no uses y editarlos después en /admin/prompts.')}
        ${officialLink('https://platform.openai.com/docs/guides/prompt-engineering', 'Guía de prompt engineering de OpenAI')}
      `,
    },
    promptStep(
      'system_master',
      'Prompt maestro del sistema',
      'Define la voz, reglas de seguridad, formato de salida y conocimiento del sistema para toda la plataforma.',
      ['company_name', 'website_name', 'website_url', 'slogan', 'company_data', 'primary_color', 'secondary_color', 'accent_color'],
      `# IDENTIDAD
Sos el asistente oficial de {{company_name}} ({{website_name}}).

# TONO
Profesional, claro, en español neutro. Sin metatexto.

# REGLAS
- No publiques sin aprobación explícita.
- No inventes datos ni precios.
- Respetá la identidad visual de {{company_name}}.`
    ),
    promptStep(
      'community_master',
      'Prompt maestro de community manager',
      'Adapta el contenido al formato y tono de cada red social (LinkedIn, X, Instagram, etc.).',
      ['company_name', 'website_name', 'website_url', 'slogan', 'company_data'],
      `Sos el Community Manager de {{company_name}}.
Adaptá el contenido a cada red social:
- LinkedIn: profesional, 150-250 palabras, 3-5 hashtags.
- X / Twitter: conciso, gancho inicial, máximo 280 caracteres.
- Instagram: caption visual, emojis, líneas cortas.
Mantené la voz de marca y agregá un CTA suave cuando tenga sentido.`
    ),
    promptStep(
      'image_master',
      'Prompt maestro de imágenes',
      'Guía la generación de imágenes (hero, ilustraciones, gráficos) para que respeten la marca.',
      ['company_name', 'website_name', 'primary_color', 'secondary_color', 'accent_color', 'logo_path', 'slogan'],
      `# ESTILO DE IMAGEN
Imagen profesional, moderna, alineada con {{company_name}}.

# RESTRICCIONES
- No incluyas texto, logos ni letras dentro de la imagen.
- Usá la paleta de la marca: {{primary_color}}, {{secondary_color}}, {{accent_color}}.
- Preferí ilustraciones limpias o fotografía de alta calidad.

# DESCRIPCIÓN
{{prompt}}`
    ),
    promptStep(
      'image_edit_master',
      'Prompt maestro de edición de imágenes',
      'Indica cómo transformar o retocar una imagen existente (img2img, retoques, variantes).',
      ['company_name', 'website_name', 'edit_instruction', 'primary_color', 'accent_color'],
      `Editá la imagen de referencia según la siguiente instrucción: {{edit_instruction}}.
Mantené la identidad de {{company_name}} y la paleta de marca.
No agregues texto ni logos dentro de la imagen.`
    ),
    promptStep(
      'video_master',
      'Prompt maestro de video',
      'Describe el estilo, movimiento, duración y mensaje de los videos generados.',
      ['company_name', 'website_name', 'post.title', 'post.content', 'primary_color', 'accent_color'],
      `# VIDEO PARA {{company_name}}
Estilo: cinematográfico, transiciones suaves, música de fondo acorde.
Duración: 5-15 segundos.
Mensaje: {{post.content}}
Restricciones: sin texto superpuesto, sin logos internos.`
    ),
    promptStep(
      'audio_master',
      'Prompt maestro de audio',
      'Define género, estado de ánimo, duración y uso de pistas de audio o efectos.',
      ['company_name', 'website_name', 'post.title', 'post.content'],
      `# AUDIO PARA {{company_name}}
Género: ambiente corporativo moderno.
Estado de ánimo: optimista y profesional.
Duración: 30 segundos.
Uso: fondo para video o publicación social.`
    ),
  ],
};
