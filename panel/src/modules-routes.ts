/**
 * modules-routes.ts - HTTP API for the on/off module system.
 *
 * Purpose:
 *   Let admins inspect and change which panel modules are active, apply
 *   one-click presets, and restore defaults. Reads combine the license
 *   (hard gate) with local overrides (feature_overrides); writes only touch
 *   local overrides and never bypass the license.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import type { Context } from 'hono';
import { z } from 'zod';
import { hasPermission } from './rbac';
import {
  setFeatureOverride,
  deleteFeatureOverride,
  clearFeatureOverrides,
} from './db';
import {
  MODULE_GROUPS,
  CORE_MODULES,
  PRESETS,
  TOGGLEABLE_FEATURES,
  DEFAULT_OFF_FEATURES,
  applyPreset,
} from './modules';
import { renderModulesPage, resolveModuleSync } from './modules-views';
import { logger } from './logger';

/**
 * @summary Register the modules API and admin page on the app.
 * @param app - Hono app instance.
 * @param requireAuth - Auth middleware factory from index.ts.
 * @param renderHtml - Optional HTML responder (injects CSP nonce); falls back to c.html.
 */
export function registerModuleRoutes(app: any, requireAuth: any, renderHtml?: (c: Context, html: string, status?: number) => Response) {
  const respond = renderHtml ?? ((c: any, html: string, status?: number) => c.html(html, status));

  // Admin UI: presets, toggles, search and always-on section. Any authenticated
  // user can see it; only modules.manage holders get working controls.
  app.get('/admin/modules', requireAuth(async (c: Context, user: any) => {
    const canManage = hasPermission(user.id, 'modules.manage');
    return respond(c, renderModulesPage({ username: user.username, role: user.role }, canManage));
  }));

  // Read-only state: any authenticated user (the UI needs it for menus/badges).
  app.get('/admin/api/modules', requireAuth(async (c: Context) => {
    const groups = [];
    for (const group of MODULE_GROUPS) {
      const modules = [];
      for (const mod of group.modules) {
        modules.push(resolveModuleSync(mod));
      }
      groups.push({ ...group, modules });
    }
    return c.json({
      core: CORE_MODULES,
      groups,
      presets: PRESETS.map(({ id, label, forWho, description }) => ({ id, label, forWho, description })),
    });
  }));

  // Toggle a single module. Activating restores the license default (no
  // override row); deactivating writes an explicit local OFF override.
  // Exception: DEFAULT_OFF_FEATURES (agentic_runtime y los triggers
  // agenticos) tienen semantica default-OFF real, asi que activarlos debe
  // persistir un override ON explicito (ver agents/runtime-feature).
  app.put('/admin/api/modules/:feature', requireAuth(async (c: Context, user: any) => {
    if (!hasPermission(user.id, 'modules.manage')) {
      return c.json({ error: 'Necesitás permiso de administrador para cambiar módulos.' }, 403);
    }
    const feature = c.req.param('feature');
    if (!feature || !TOGGLEABLE_FEATURES.includes(feature as any)) {
      return c.json({ error: 'Módulo desconocido.' }, 404);
    }
    let body: { enabled?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Pedido inválido.' }, 400);
    }
    const parsed = z.object({ enabled: z.boolean() }).safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'El campo "enabled" debe ser verdadero o falso.' }, 400);
    }
    if (parsed.data.enabled) {
      if (DEFAULT_OFF_FEATURES.has(feature)) {
        setFeatureOverride(feature, true);
      } else {
        deleteFeatureOverride(feature);
      }
    } else {
      setFeatureOverride(feature, false);
    }
    logger.info(`[modules] ${user.email || user.id} ${parsed.data.enabled ? 'activó' : 'desactivó'} el módulo ${feature}`);
    const mod = MODULE_GROUPS.flatMap((g) => g.modules).find((m) => m.feature === feature)!;
    return c.json({ ok: true, module: resolveModuleSync(mod) });
  }));

  // Apply a one-click preset.
  app.post('/admin/api/modules/preset', requireAuth(async (c: Context, user: any) => {
    if (!hasPermission(user.id, 'modules.manage')) {
      return c.json({ error: 'Necesitás permiso de administrador para cambiar módulos.' }, 403);
    }
    let body: { preset?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Pedido inválido.' }, 400);
    }
    const parsed = z.object({ preset: z.string().min(1) }).safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Indicá qué preset querés aplicar.' }, 400);
    }
    const preset = applyPreset(parsed.data.preset);
    if (!preset) {
      return c.json({ error: 'Preset desconocido. Opciones: esencial, estandar, avanzado, total.' }, 404);
    }
    logger.info(`[modules] ${user.email || user.id} aplicó el preset ${preset.id}`);
    return c.json({ ok: true, preset: preset.id, label: preset.label });
  }));

  // Restore defaults: remove every local override.
  app.delete('/admin/api/modules/overrides', requireAuth(async (c: Context, user: any) => {
    if (!hasPermission(user.id, 'modules.manage')) {
      return c.json({ error: 'Necesitás permiso de administrador para cambiar módulos.' }, 403);
    }
    clearFeatureOverrides();
    logger.info(`[modules] ${user.email || user.id} restauró los módulos por defecto`);
    return c.json({ ok: true });
  }));
}
