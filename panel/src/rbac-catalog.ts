/*
 * rbac-catalog.ts - Canonical RBAC permission catalog and default role mapping.
 *
 * Single source of truth for the permission catalog seeded into the
 * permissions table. Both the runtime (rbac.ts) and the migration script
 * (scripts/migrate.ts) import from here so the seeded catalog can never
 * drift again (e.g. crm.view / crm.manage missing on existing databases).
 *
 * Copyright (C) 2024-2026 Reteia core team
 *
 * This file is part of the Reteia panel. Related files: rbac.ts, db.ts.
 * License: see the LICENSE file at the project root.
 */

/**
 * @summary Shape of a seedable permission row.
 */
export interface PermissionSeed {
  name: string;
  description: string;
  resource: string;
  action: string;
}

/**
 * @summary Canonical list of RBAC permissions shipped with the panel.
 *
 * Each entry maps a dotted permission name (resource.action) to a human
 * description. Used to seed the permissions table on first run.
 */
export const DEFAULT_PERMISSIONS: PermissionSeed[] = [
  { name: 'brand.edit', description: 'Editar configuración de marca', resource: 'brand', action: 'edit' },
  { name: 'brand.view', description: 'Ver configuración de marca', resource: 'brand', action: 'view' },
  { name: 'llm.edit', description: 'Gestionar configuraciones LLM', resource: 'llm', action: 'edit' },
  { name: 'llm.view', description: 'Ver configuraciones LLM', resource: 'llm', action: 'view' },
  { name: 'image.edit', description: 'Gestionar configuraciones de imagen', resource: 'image', action: 'edit' },
  { name: 'image.view', description: 'Ver configuraciones de imagen', resource: 'image', action: 'view' },
  { name: 'video.edit', description: 'Gestionar configuraciones de video', resource: 'video', action: 'edit' },
  { name: 'video.view', description: 'Ver configuraciones de video', resource: 'video', action: 'view' },
  { name: 'audio.edit', description: 'Gestionar configuraciones de audio', resource: 'audio', action: 'edit' },
  { name: 'audio.view', description: 'Ver configuraciones de audio', resource: 'audio', action: 'view' },
  { name: 'users.manage', description: 'Gestionar usuarios y roles', resource: 'users', action: 'manage' },
  { name: 'users.view', description: 'Ver usuarios', resource: 'users', action: 'view' },
  { name: 'modules.manage', description: 'Activar o desactivar módulos del panel', resource: 'modules', action: 'manage' },
  { name: 'posts.create', description: 'Crear contenido', resource: 'posts', action: 'create' },
  { name: 'posts.edit', description: 'Editar borradores', resource: 'posts', action: 'edit' },
  { name: 'posts.publish', description: 'Publicar contenido', resource: 'posts', action: 'publish' },
  { name: 'posts.approve', description: 'Aprobar contenido', resource: 'posts', action: 'approve' },
  { name: 'posts.reject', description: 'Rechazar contenido', resource: 'posts', action: 'reject' },
  { name: 'accounts.manage', description: 'Gestionar cuentas sociales', resource: 'accounts', action: 'manage' },
  { name: 'accounts.view', description: 'Ver cuentas sociales', resource: 'accounts', action: 'view' },
  { name: 'analytics.view', description: 'Ver analytics', resource: 'analytics', action: 'view' },
  { name: 'analytics.export', description: 'Exportar analytics', resource: 'analytics', action: 'export' },
  { name: 'analytics.refresh', description: 'Forzar recolección de métricas', resource: 'analytics', action: 'refresh' },
  { name: 'social.view', description: 'Ver dashboard social, inbox, calendar y health', resource: 'social', action: 'view' },
  { name: 'social.edit', description: 'Gestionar inbox, health checks y acciones sociales', resource: 'social', action: 'edit' },
  { name: 'social_intel.view', description: 'Ver inteligencia social, insights y ranking de creativos', resource: 'social_intel', action: 'view' },
  { name: 'social_intel.refresh', description: 'Refrescar inteligencia social e insights', resource: 'social_intel', action: 'refresh' },
  { name: 'deploy.run', description: 'Ejecutar build y deploy', resource: 'deploy', action: 'run' },
  { name: 'deploy.view', description: 'Ver deploy', resource: 'deploy', action: 'view' },
  { name: 'websites.view', description: 'Ver sitios web', resource: 'websites', action: 'view' },
  { name: 'websites.manage', description: 'Gestionar sitios web', resource: 'websites', action: 'manage' },
  { name: 'link_in_bio.view', description: 'Ver páginas Link in Bio', resource: 'link_in_bio', action: 'view' },
  { name: 'link_in_bio.edit', description: 'Gestionar páginas Link in Bio', resource: 'link_in_bio', action: 'edit' },
  { name: 'link_in_bio.deploy', description: 'Deployar páginas Link in Bio', resource: 'link_in_bio', action: 'deploy' },
  { name: 'settings.edit', description: 'Editar configuración general', resource: 'settings', action: 'edit' },
  { name: 'settings.view', description: 'Ver configuración general', resource: 'settings', action: 'view' },
  { name: 'backups.manage', description: 'Gestionar backups', resource: 'backups', action: 'manage' },
  { name: 'backups.view', description: 'Ver backups', resource: 'backups', action: 'view' },
  { name: 'prompts.edit', description: 'Editar prompts maestros', resource: 'prompts', action: 'edit' },
  { name: 'prompts.view', description: 'Ver prompts maestros', resource: 'prompts', action: 'view' },
  { name: 'assets.manage', description: 'Gestionar biblioteca de assets', resource: 'assets', action: 'manage' },
  { name: 'assets.view', description: 'Ver biblioteca de assets', resource: 'assets', action: 'view' },
  { name: 'agents.manage', description: 'Gestionar agentes', resource: 'agents', action: 'manage' },
  { name: 'agents.view', description: 'Ver agentes', resource: 'agents', action: 'view' },
  { name: 'help.view', description: 'Ver centro de ayuda', resource: 'help', action: 'view' },
  { name: 'billing.view', description: 'Ver billing y créditos', resource: 'billing', action: 'view' },
  { name: 'billing.edit', description: 'Gestionar billing y créditos', resource: 'billing', action: 'edit' },
  { name: 'workflows.view', description: 'Ver workflows de agentes', resource: 'workflows', action: 'view' },
  { name: 'workflows.manage', description: 'Gestionar workflows de agentes', resource: 'workflows', action: 'manage' },
  { name: 'repurpose.view', description: 'Ver repurposing de contenido', resource: 'repurpose', action: 'view' },
  { name: 'repurpose.create', description: 'Crear repurposing de contenido', resource: 'repurpose', action: 'create' },
  { name: 'competitors.view', description: 'Ver inteligencia de competidores', resource: 'competitors', action: 'view' },
  { name: 'competitors.manage', description: 'Gestionar competidores', resource: 'competitors', action: 'manage' },
  { name: 'webhooks.view', description: 'Ver webhooks', resource: 'webhooks', action: 'view' },
  { name: 'webhooks.manage', description: 'Gestionar webhooks', resource: 'webhooks', action: 'manage' },
  { name: 'rss.view', description: 'Ver feeds RSS y artículos detectados', resource: 'rss', action: 'view' },
  { name: 'rss.manage', description: 'Gestionar feeds RSS y forzar procesamiento', resource: 'rss', action: 'manage' },
  { name: 'reviews.view', description: 'Ver dashboard de reseñas', resource: 'reviews', action: 'view' },
  { name: 'reviews.reply', description: 'Responder reseñas manualmente', resource: 'reviews', action: 'reply' },
  { name: 'reviews.sync', description: 'Sincronizar reseñas manualmente', resource: 'reviews', action: 'sync' },
  { name: 'reviews.suggest', description: 'Sugerir respuestas con IA', resource: 'reviews', action: 'suggest' },
  { name: 'reviews.manage', description: 'Gestionar estados de reseñas', resource: 'reviews', action: 'manage' },
  { name: 'ad_comments.view', description: 'Ver comentarios de publicidades', resource: 'ad_comments', action: 'view' },
  { name: 'ad_comments.manage', description: 'Gestionar cuentas de ads y responder comentarios', resource: 'ad_comments', action: 'manage' },
  { name: 'reports.view', description: 'Ver reportes narrativos', resource: 'reports', action: 'view' },
  { name: 'reports.manage', description: 'Gestionar reportes narrativos', resource: 'reports', action: 'manage' },
  { name: 'test_reports.view', description: 'Ver reportes de tests y cobertura', resource: 'test_reports', action: 'view' },
  { name: 'test_reports.manage', description: 'Ejecutar y gestionar reportes de tests', resource: 'test_reports', action: 'manage' },
  { name: 'case_studies.view', description: 'Ver casos de éxito de Reteia', resource: 'case_studies', action: 'view' },
  { name: 'case_studies.manage', description: 'Gestionar casos de éxito de Reteia', resource: 'case_studies', action: 'manage' },
  { name: 'mcp.view', description: 'Ver configuración MCP', resource: 'mcp', action: 'view' },
  { name: 'mcp.edit', description: 'Editar configuración MCP', resource: 'mcp', action: 'edit' },
  { name: 'email.view', description: 'Ver configuraciones y campañas de email', resource: 'email', action: 'view' },
  { name: 'email.manage', description: 'Gestionar configuraciones de email', resource: 'email', action: 'manage' },
  { name: 'email.send', description: 'Enviar tests y campañas de email', resource: 'email', action: 'send' },
  { name: 'wordpress.view', description: 'Ver sitios WordPress conectados', resource: 'wordpress', action: 'view' },
  { name: 'wordpress.manage', description: 'Gestionar sitios WordPress', resource: 'wordpress', action: 'manage' },
  { name: 'wordpress.publish', description: 'Publicar contenido en WordPress', resource: 'wordpress', action: 'publish' },
  { name: 'telegram.view', description: 'Ver cuentas de Telegram conectadas', resource: 'telegram', action: 'view' },
  { name: 'telegram.manage', description: 'Gestionar cuentas de Telegram', resource: 'telegram', action: 'manage' },
  { name: 'telegram.publish', description: 'Publicar contenido en Telegram', resource: 'telegram', action: 'publish' },
  { name: 'reddit.view', description: 'Ver cuentas de Reddit conectadas', resource: 'reddit', action: 'view' },
  { name: 'reddit.manage', description: 'Gestionar cuentas de Reddit', resource: 'reddit', action: 'manage' },
  { name: 'reddit.publish', description: 'Publicar contenido en Reddit', resource: 'reddit', action: 'publish' },
  { name: 'twitch.view', description: 'Ver cuentas de Twitch conectadas', resource: 'twitch', action: 'view' },
  { name: 'twitch.manage', description: 'Gestionar cuentas de Twitch', resource: 'twitch', action: 'manage' },
  { name: 'twitch.publish', description: 'Publicar contenido en Twitch', resource: 'twitch', action: 'publish' },
  { name: 'tutorials.view', description: 'Ver tutoriales en video', resource: 'tutorials', action: 'view' },
  { name: 'tutorials.manage', description: 'Gestionar tutoriales en video', resource: 'tutorials', action: 'manage' },
  { name: 'crm.view', description: 'Ver conectores CRM y mensajería', resource: 'crm', action: 'view' },
  { name: 'crm.manage', description: 'Gestionar conectores CRM y mensajería', resource: 'crm', action: 'manage' },
  { name: 'research.view', description: 'Ver investigaciones del asesor de IA', resource: 'research', action: 'view' },
  { name: 'research.manage', description: 'Gestionar investigaciones del asesor de IA', resource: 'research', action: 'manage' },
  { name: 'utm.view', description: 'Ver links UTM y métricas de ROI', resource: 'utm', action: 'view' },
  { name: 'utm.edit', description: 'Crear, editar y eliminar links UTM y métricas', resource: 'utm', action: 'edit' },
  { name: 'hashtags.view', description: 'Ver banco de hashtags y sugerencias', resource: 'hashtags', action: 'view' },
  { name: 'hashtags.manage', description: 'Gestionar banco de hashtags', resource: 'hashtags', action: 'manage' },
  { name: 'advocacy.view', description: 'Ver campañas de employee advocacy disponibles', resource: 'advocacy', action: 'view' },
  { name: 'advocacy.share', description: 'Compartir contenido de advocacy en redes personales', resource: 'advocacy', action: 'share' },
  { name: 'advocacy.manage', description: 'Gestionar campañas de employee advocacy', resource: 'advocacy', action: 'manage' },
  { name: 'influencers.view', description: 'Ver influencers y creadores', resource: 'influencers', action: 'view' },
  { name: 'influencers.manage', description: 'Gestionar influencers, colaboraciones y scoring', resource: 'influencers', action: 'manage' },
  { name: 'ads.view', description: 'Ver publicidad pagada', resource: 'ads', action: 'view' },
  { name: 'ads.manage', description: 'Gestionar campañas, ad sets, audiencias, creativos y ads', resource: 'ads', action: 'manage' },
  { name: 'ads.metrics.sync', description: 'Sincronizar métricas de publicidad pagada', resource: 'ads', action: 'metrics.sync' },
  { name: 'content.plagiarism.check', description: 'Verificar originalidad de contenido', resource: 'content', action: 'plagiarism.check' },
  { name: 'content.research.use', description: 'Usar asistente de investigación y citas', resource: 'content', action: 'research.use' },
  { name: 'content.seo.analyze', description: 'Usar asistente SEO', resource: 'content', action: 'seo.analyze' },
  { name: 'content.geo.optimize', description: 'Usar optimizador GEO para IA search', resource: 'content', action: 'geo.optimize' },
  { name: 'content.predict.view', description: 'Ver predicción de engagement', resource: 'content', action: 'predict.view' },
  { name: 'content.grammar.check', description: 'Revisar gramática y estilo de contenido', resource: 'content', action: 'grammar.check' },
  { name: 'content.brandvoice.manage', description: 'Gestionar perfiles de voz de marca', resource: 'content', action: 'brandvoice.manage' },
  { name: 'templates.view', description: 'Ver plantillas de contenido', resource: 'templates', action: 'view' },
  { name: 'templates.manage', description: 'Gestionar plantillas de contenido', resource: 'templates', action: 'manage' },
  { name: 'templates.use', description: 'Usar plantillas de contenido en el composer', resource: 'templates', action: 'use' },
  { name: 'security.view', description: 'Ver escáner de seguridad y eventos', resource: 'security', action: 'view' },
  { name: 'security.manage', description: 'Ejecutar escáner y aplicar fixes', resource: 'security', action: 'manage' },
  { name: 'gdpr.view', description: 'Ver configuración GDPR/LGPD, exportar datos propios y ver inventario', resource: 'gdpr', action: 'view' },
  { name: 'gdpr.manage', description: 'Gestionar políticas de retención y solicitudes de eliminación', resource: 'gdpr', action: 'manage' },
  { name: 'system.admin', description: 'Acceso total de superadmin', resource: 'system', action: 'admin' },
];

/**
 * @summary Legacy permissions still enforced by routes (e.g. roles.manage,
 * email.edit, listening.*, ops.*) that were seeded by scripts/migrate.ts but
 * never made it into the public catalog.
 *
 * Kept here so fresh installs keep seeding them; the additive seed never
 * removes rows, so databases that already have them are unaffected.
 */
export const LEGACY_EXTRA_PERMISSIONS: PermissionSeed[] = [
  { name: 'roles.manage', description: 'Gestionar roles y permisos', resource: 'roles', action: 'manage' },
  { name: 'email.edit', description: 'Configurar SMTP, suscriptores y reportes de email', resource: 'email', action: 'edit' },
  { name: 'listening.view', description: 'Ver escucha social y menciones', resource: 'listening', action: 'view' },
  { name: 'listening.manage', description: 'Gestionar consultas de escucha social', resource: 'listening', action: 'manage' },
  { name: 'ops.view', description: 'Ver dashboard de operaciones de instancias', resource: 'ops', action: 'view' },
  { name: 'ops.manage', description: 'Gestionar clientes, instancias y tickets de soporte', resource: 'ops', action: 'manage' },
];

/**
 * @summary Role links historically seeded by scripts/migrate.ts for the
 * legacy permissions above. Additive only: merged into SEED_ROLE_PERMISSIONS
 * so a fresh install ends up identical to a migrated database.
 */
export const LEGACY_EXTRA_ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ['users.manage', 'roles.manage', 'listening.view', 'listening.manage', 'ops.view', 'ops.manage', 'email.edit'],
  editor: ['listening.view'],
  viewer: ['listening.view', 'email.view'],
  developer: ['listening.view', 'listening.manage', 'users.manage', 'users.view', 'roles.manage', 'email.edit', 'email.view'],
};

// Default role → permission mapping.
/**
 * @summary Pre-defined permission sets for each built-in role.
 *
 * superadmin receives every permission; admin and editor match the legacy
 * behaviour; viewer is read-only; developer focuses on AI/integrations;
 * advocate is limited to employee advocacy actions.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<string, string[]> = {
  superadmin: DEFAULT_PERMISSIONS.map(p => p.name),
  admin: [
    'brand.edit', 'brand.view',
    'llm.edit', 'llm.view',
    'image.edit', 'image.view',
    'video.edit', 'video.view',
    'audio.edit', 'audio.view',
    'users.view',
    'modules.manage',
    'posts.create', 'posts.edit', 'posts.publish', 'posts.approve', 'posts.reject',
    'accounts.manage', 'accounts.view',
    'analytics.view', 'analytics.export', 'analytics.refresh',
    'social.view', 'social.edit',
    'social_intel.view', 'social_intel.refresh',
    'deploy.run', 'deploy.view',
    'websites.view', 'websites.manage',
    'link_in_bio.view', 'link_in_bio.edit', 'link_in_bio.deploy',
    'settings.edit', 'settings.view',
    'backups.manage', 'backups.view',
    'prompts.edit', 'prompts.view',
    'assets.manage', 'assets.view',
    'agents.manage', 'agents.view',
    'workflows.view', 'workflows.manage',
    'repurpose.view', 'repurpose.create',
    'competitors.view', 'competitors.manage',
    'webhooks.view', 'webhooks.manage',
    'rss.view', 'rss.manage',
    'reviews.view', 'reviews.reply', 'reviews.sync', 'reviews.suggest', 'reviews.manage',
    'ad_comments.view', 'ad_comments.manage',
    'ads.view', 'ads.manage', 'ads.metrics.sync',
    'content.plagiarism.check', 'content.research.use', 'content.seo.analyze', 'content.geo.optimize', 'content.predict.view', 'content.grammar.check', 'content.brandvoice.manage',
    'templates.view', 'templates.manage', 'templates.use',
    'reports.view', 'reports.manage',
    'case_studies.view', 'case_studies.manage',
    'mcp.view', 'mcp.edit',
    'email.view', 'email.manage', 'email.send',
    'wordpress.view', 'wordpress.manage', 'wordpress.publish',
    'telegram.view', 'telegram.manage', 'telegram.publish',
    'reddit.view', 'reddit.manage', 'reddit.publish',
    'twitch.view', 'twitch.manage', 'twitch.publish',
    'tutorials.view', 'tutorials.manage',
    'crm.view', 'crm.manage',
    'research.view', 'research.manage',
    'utm.view', 'utm.edit',
    'hashtags.view', 'hashtags.manage',
    'advocacy.view', 'advocacy.manage', 'advocacy.share',
    'influencers.view', 'influencers.manage',
    'help.view',
    'billing.view', 'billing.edit',
    'security.view', 'security.manage',
    'gdpr.view', 'gdpr.manage',
    'test_reports.view', 'test_reports.manage',
  ],
  editor: [
    'brand.view',
    'llm.view',
    'image.view',
    'video.view',
    'audio.view',
    'posts.create', 'posts.edit',
    'accounts.view',
    'analytics.view',
    'social.view',
    'social_intel.view',
    'settings.view',
    'link_in_bio.view',
    'prompts.view',
    'assets.view',
    'utm.view',
    'agents.view',
    'workflows.view',
    'repurpose.view', 'repurpose.create',
    'competitors.view',
    'webhooks.view',
    'rss.view',
    'reviews.view', 'reviews.reply', 'reviews.suggest',
    'ad_comments.view',
    'ads.view',
    'reports.view',
    'case_studies.view',
    'hashtags.view',
    'influencers.view',
    'content.plagiarism.check', 'content.research.use', 'content.seo.analyze', 'content.geo.optimize', 'content.predict.view', 'content.grammar.check', 'content.brandvoice.manage',
    'templates.view', 'templates.use',
    'email.view', 'email.send',
    'wordpress.view', 'wordpress.publish',
    'telegram.view', 'telegram.publish',
    'reddit.view', 'reddit.publish',
    'twitch.view', 'twitch.publish',
    'tutorials.view',
    'crm.view',
    'help.view',
    'billing.view',
    'security.view',
    'gdpr.view',
  ],
  viewer: [
    'brand.view',
    'llm.view',
    'image.view',
    'video.view',
    'audio.view',
    'accounts.view',
    'telegram.view',
    'reddit.view',
    'twitch.view',
    'tutorials.view',
    'analytics.view',
    'settings.view',
    'prompts.view',
    'assets.view',
    'workflows.view',
    'repurpose.view',
    'competitors.view',
    'webhooks.view',
    'rss.view',
    'reviews.view',
    'ad_comments.view',
    'reports.view',
    'influencers.view',
    'help.view',
    'billing.view',
    'security.view',
    'gdpr.view',
    'test_reports.view',
  ],
  developer: [
    'llm.edit', 'llm.view',
    'image.edit', 'image.view',
    'video.edit', 'video.view',
    'audio.edit', 'audio.view',
    'settings.edit', 'settings.view',
    'backups.view',
    'prompts.edit', 'prompts.view',
    'assets.manage', 'assets.view',
    'agents.manage', 'agents.view',
    'workflows.view', 'workflows.manage',
    'repurpose.view', 'repurpose.create',
    'competitors.view', 'competitors.manage',
    'webhooks.view', 'webhooks.manage',
    'rss.view', 'rss.manage',
    'reports.view', 'reports.manage',
    'mcp.view', 'mcp.edit',
    'research.view', 'research.manage',
    'content.plagiarism.check', 'content.research.use', 'content.geo.optimize', 'content.grammar.check', 'content.brandvoice.manage',
    'templates.view', 'templates.manage', 'templates.use',
    'influencers.view', 'influencers.manage',
    'deploy.view',
    'websites.view', 'websites.manage',
    'link_in_bio.view', 'link_in_bio.edit', 'link_in_bio.deploy',
    'help.view',
    'security.view', 'security.manage',
    'gdpr.view', 'gdpr.manage',
    'test_reports.view', 'test_reports.manage',
  ],
  advocate: [
    'advocacy.view', 'advocacy.share',
    'accounts.view',
    'help.view',
  ],
};

/**
 * @summary Full catalog seeded into the permissions table: the canonical
 * DEFAULT_PERMISSIONS plus the legacy extras. Single list consumed by both
 * scripts/migrate.ts and ensurePermissionCatalog() in rbac.ts.
 */
export const ALL_SEED_PERMISSIONS: PermissionSeed[] = [
  ...DEFAULT_PERMISSIONS,
  ...LEGACY_EXTRA_PERMISSIONS,
];

/**
 * @summary Complete additive role → permission seed map.
 *
 * Starts from DEFAULT_ROLE_PERMISSIONS, gives superadmin every seeded
 * permission (canonical + legacy) and merges the legacy extras so a fresh
 * install is seeded exactly like a migrated one. The seed only inserts
 * missing rows; it never removes links an operator may have customised.
 */
export const SEED_ROLE_PERMISSIONS: Record<string, string[]> = (() => {
  const merged: Record<string, string[]> = {};
  for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
    merged[role] = [...perms];
  }
  merged.superadmin = ALL_SEED_PERMISSIONS.map((p) => p.name);
  for (const [role, perms] of Object.entries(LEGACY_EXTRA_ROLE_PERMISSIONS)) {
    merged[role] = [...new Set([...(merged[role] ?? []), ...perms])];
  }
  return merged;
})();
