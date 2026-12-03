/**
 * index.ts - Wizard registry and re-exports
 *
 * Collects every onboarding/configuration wizard in the Reteia panel into a
 * single registry, builds an ID-based lookup table, and re-exports each wizard
 * for direct consumption by the wizard framework and admin routes.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { onboardingWizard } from './onboarding';
import { generalWizard } from './general';
import { brandWizard } from './brand';
import { promptsWizard } from './prompts';
import { llmWizard } from './llm';
import { emailWizard } from './email';
import { emailChannelWizard } from './email-channel';
import { adsWizard } from './ads';
import { mcpWizard } from './mcp';
import { plagiarismWizard } from './plagiarism';
import { aiWritersWizard } from './ai-writers';
import { researchWizard } from './research';
import { seoWizard } from './seo';
import { wordpressWizard } from './wordpress';
import { grammarWizard } from './grammar';
import { templatesWizard } from './templates';
import { tutorialsWizard } from './tutorials';
import { linkedinWizard } from './linkedin';
import { twitterWizard } from './twitter';
import { facebookWizard } from './facebook';
import { instagramWizard } from './instagram';
import { blueskyWizard } from './bluesky';
import { tiktokWizard } from './tiktok';
import { pinterestWizard } from './pinterest';
import { youtubeWizard } from './youtube';
import { threadsWizard } from './threads';
import { mastodonWizard } from './mastodon';
import { redditWizard } from './reddit';
import { twitchWizard } from './twitch';
import { telegramWizard } from './telegram';
import { googleBusinessWizard } from './google-business';
import { searchVerificationWizard } from './search-verification';
import { lookerStudioWizard } from './looker-studio';
import { crmConnectorsWizard } from './crm-connectors';
import { automationWizard } from './automation';
import { modulesWizard } from './modules';
import { homeAgenticoWizard } from './home-agentico';
import { iaSotaWizard } from './ia-sota';
import { equipoAccesosWizard } from './equipo-accesos';
import { contenidoAvanzadoWizard } from './contenido-avanzado';
import { audienciaWizard } from './audiencia';
import { multimediaWizard } from './multimedia';
import { analiticaWizard } from './analitica';
import { conocimientoWizard } from './conocimiento';
import { apiAccesoWizard } from './api-acceso';
import { marcaBlancaWizard } from './marca-blanca';
import { agentesAutonomosWizard } from './agentes-autonomos';
import { ajustesSistemaWizard } from './ajustes-sistema';
import type { Wizard } from '../wizard-framework';

export { wizardValidators, validateWizardConfig, type WizardConfigIssue, type WizardValidator } from './validate';

/**
 * allWizards - Complete ordered list of panel configuration wizards.
 */
export const allWizards: Wizard[] = [
  // CW-178 (W1): el wizard inicial todo-en-uno (alta de cliente: Reteia + Odoo
  // + SgChat en un solo flujo) vive acá para tener su tarjeta en el hub. Se
  // sirve por sus rutas dedicadas /admin/onboarding (ejecutan las altas reales
  // y le inyectan el run a los pasos); por la ruta genérica /admin/wizard/:id
  // los pasos muestran un aviso honesto y no ejecutan nada.
  onboardingWizard,
  generalWizard,
  brandWizard,
  modulesWizard,
  promptsWizard,
  llmWizard,
  emailWizard,
  emailChannelWizard,
  adsWizard,
  mcpWizard,
  linkedinWizard,
  twitterWizard,
  facebookWizard,
  instagramWizard,
  blueskyWizard,
  tiktokWizard,
  pinterestWizard,
  youtubeWizard,
  threadsWizard,
  mastodonWizard,
  redditWizard,
  twitchWizard,
  googleBusinessWizard,
  searchVerificationWizard,
  lookerStudioWizard,
  crmConnectorsWizard,
  automationWizard,
  plagiarismWizard,
  aiWritersWizard,
  researchWizard,
  seoWizard,
  wordpressWizard,
  grammarWizard,
  templatesWizard,
  tutorialsWizard,
  telegramWizard,
  homeAgenticoWizard,
  iaSotaWizard,
  // CW-202: wizards de cobertura completa (áreas configurables que no tenían
  // asistente propio).
  equipoAccesosWizard,
  contenidoAvanzadoWizard,
  audienciaWizard,
  multimediaWizard,
  analiticaWizard,
  conocimientoWizard,
  apiAccesoWizard,
  marcaBlancaWizard,
  agentesAutonomosWizard,
  ajustesSistemaWizard,
];

/**
 * wizardById - Fast lookup table from wizard identifier to wizard definition.
 */
export const wizardById: Record<string, Wizard> = Object.fromEntries(
  // Build [id, wizard] pairs for O(1) wizard lookup by identifier.
  allWizards.map(w => [w.id, w])
);

export {
  onboardingWizard,
  generalWizard,
  brandWizard,
  modulesWizard,
  promptsWizard,
  llmWizard,
  emailWizard,
  emailChannelWizard,
  adsWizard,
  mcpWizard,
  linkedinWizard,
  twitterWizard,
  facebookWizard,
  instagramWizard,
  blueskyWizard,
  tiktokWizard,
  pinterestWizard,
  youtubeWizard,
  threadsWizard,
  mastodonWizard,
  redditWizard,
  twitchWizard,
  googleBusinessWizard,
  searchVerificationWizard,
  lookerStudioWizard,
  crmConnectorsWizard,
  automationWizard,
  plagiarismWizard,
  aiWritersWizard,
  researchWizard,
  seoWizard,
  wordpressWizard,
  grammarWizard,
  templatesWizard,
  tutorialsWizard,
  telegramWizard,
  homeAgenticoWizard,
  iaSotaWizard,
  equipoAccesosWizard,
  contenidoAvanzadoWizard,
  audienciaWizard,
  multimediaWizard,
  analiticaWizard,
  conocimientoWizard,
  apiAccesoWizard,
  marcaBlancaWizard,
  agentesAutonomosWizard,
  ajustesSistemaWizard,
};

// Re-export del contrato IA SOTA: index.ts consume IA_SOTA_FEATURES desde el
// barrel ('./wizards'), no desde el módulo concreto.
export { IA_SOTA_FEATURES } from './ia-sota';
// CW-202: contratos de save de los wizards de cobertura (index.ts los cablea
// en applyWizardSave, mismo patrón que ia-sota).
export { applyEquipoSave } from './equipo-accesos';
export { applyContenidoSave } from './contenido-avanzado';
export { applyAudienciaSave } from './audiencia';
export { applyMultimediaSave } from './multimedia';
export { applyAnaliticaSave } from './analitica';
export { applyConocimientoSave } from './conocimiento';
export { applyApiAccesoSave } from './api-acceso';
export { applyMarcaBlancaSave } from './marca-blanca';
export { applyAgentesAutonomosSave } from './agentes-autonomos';
export { applyAjustesSistemaSave } from './ajustes-sistema';
