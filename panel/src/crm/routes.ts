// Rutas admin de la capa CRM genérica vía MCP + endpoint JSON para encolar leads.
// Todo detrás del feature flag 'crm_generic_mcp' y, para ejecutar sync, de un
// mapeo confirmado por un humano.
import type { Hono } from 'hono';
import { setFeatureOverride, getFeatureOverride, getAllLeadResponsibles, getLeadResponsibleById, createLeadResponsible, updateLeadResponsible, deleteLeadResponsible } from '../db';
import { audit } from '../rbac';
import { getTenantContext } from '../tenant';
import * as store from './store';
import * as service from './service';
import { type MappingProposal } from './matching';
import {
  crmGenericDisabledPage,
  crmGenericListPage,
  crmGenericFormPage,
  crmGenericMappingPage,
  crmWizardPage,
  crmClientLinkagePage,
  leadResponsiblesListPage,
  leadResponsibleFormPage,
  type WizardState,
} from './views';
import type { CanonicalLead } from './canonical';
import { isLeadArea } from './canonical';
import * as ingest from './ingest';
import * as capture from './capture';
import type { TenantContext } from '../tenant';

const BASE = '/admin/integrations/crm';

function redirectWithMessage(c: any, path: string, message: string, isError = false) {
  return c.redirect(`${path}?message=${encodeURIComponent(message)}&error=${isError ? '1' : '0'}`);
}

function messageFrom(c: any): { message?: string; isError: boolean } {
  return { message: c.req.query('message') || undefined, isError: c.req.query('error') === '1' };
}

function tenantIdOf(ctx: { tenantId: string | null; isOwner: boolean }): string {
  return ctx.tenantId || 'default';
}

export function registerCrmGenericRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  // Endpoint público M2M de ingest (auth por API key, no por sesión).
  registerCrmIngestRoute(app);
  // Endpoint público y anónimo de captura web (formularios de la landing).
  registerLeadCaptureRoute(app);

  // -------------------------------------------------------------------------
  // Listado principal (con estado del feature flag)
  // -------------------------------------------------------------------------
  app.get(BASE, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) {
      const { message, isError } = messageFrom(c);
      return renderHtml(c, crmGenericDisabledPage(user, message, isError));
    }
    const connectors = store.listConnectors(ctx);
    const queueByConnector = new Map<number, store.CrmSyncQueueItem[]>();
    for (const conn of connectors) queueByConnector.set(conn.id, store.listQueue(ctx, conn.id, 5));
    const { message, isError } = messageFrom(c);
    return renderHtml(c, crmGenericListPage(user, connectors, queueByConnector, message, isError));
  }, 'crm.view'));

  // Activar el feature flag para este tenant
  app.post(`${BASE}/feature/enable`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    setFeatureOverride(service.CRM_GENERIC_FEATURE, true, tenantIdOf(ctx));
    audit(c, 'update', 'feature_override', 0, `Feature ${service.CRM_GENERIC_FEATURE} activado (tenant ${tenantIdOf(ctx)})`);
    return redirectWithMessage(c, BASE, 'CRM (MCP) activado para tu espacio de trabajo.');
  }, 'crm.manage'));

  // -------------------------------------------------------------------------
  // Vinculación de clientes (linkage triple): listado y alta/edición/baja.
  // La identidad del cliente la escribe Odoo/ISPCube (fuente de verdad);
  // acá solo persistimos la referencia cruzada por tenant.
  // Va ANTES del CRUD de conectores porque POST /crm/:id matchearía
  // /crm/linkage si se registrara después.
  // -------------------------------------------------------------------------
  function linkageInputFrom(body: any): store.ClientLinkageInput {
    const rawIspcube = String(body.ispcube_id ?? '').trim();
    return {
      sgchatConversationId: String(body.sgchat_conversation_id ?? '').trim(),
      ispcubeId: rawIspcube ? Number(rawIspcube) : null,
      displayLabel: String(body.display_label ?? '').trim(),
    };
  }

  // Estado de la API key de ingest para la UI (reveal-once; ver views.ts).
  function ingestViewOf(ctx: ReturnType<typeof getTenantContext>, plaintext?: string) {
    const active = store.getActiveIngestApiKey(ctx);
    return {
      hasActiveKey: !!active,
      createdAt: active?.created_at ?? null,
      lastUsedAt: active?.last_used_at ?? null,
      ...(plaintext ? { plaintext } : {}),
    };
  }

  // Estado de la captura web de leads para la UI (toggle + tutorial).
  function captureViewOf(ctx: ReturnType<typeof getTenantContext>) {
    return { enabled: capture.isCaptureEnabled(ctx) };
  }

  app.get(`${BASE}/linkage`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const { message, isError } = messageFrom(c);
    const editId = parseInt(c.req.query('edit') || '0') || null;
    const editing = editId ? store.getClientLinkage(ctx, editId) : undefined;
    return renderHtml(c, crmClientLinkagePage(user, store.listClientLinkages(ctx), editing, message, isError, ingestViewOf(ctx), captureViewOf(ctx)));
  }, 'crm.view'));

  // Generar / regenerar la API key del ingest M2M. El plaintext se muestra
  // UNA sola vez en la respuesta (patrón "reveal once" de src/api-keys.ts):
  // se guarda cifrado y no se puede recuperar después.
  app.post(`${BASE}/linkage/ingest-key/regenerate`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    store.revokeAllActiveIngestApiKeys(ctx);
    const plaintext = store.generateIngestApiKeyPlaintext();
    const id = store.createIngestApiKey(ctx, plaintext, user.id);
    audit(c, 'regenerate', 'crm_ingest_api_key', id, `Usuario ${user.username}`);
    return renderHtml(
      c,
      crmClientLinkagePage(
        user,
        store.listClientLinkages(ctx),
        undefined,
        'API key generada. Copiala ahora: no se vuelve a mostrar.',
        false,
        ingestViewOf(ctx, plaintext),
        captureViewOf(ctx)
      )
    );
  }, 'crm.manage'));

  app.post(`${BASE}/linkage/ingest-key/revoke`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    store.revokeAllActiveIngestApiKeys(ctx);
    audit(c, 'revoke', 'crm_ingest_api_key', 0, `Usuario ${user.username}`);
    return redirectWithMessage(c, `${BASE}/linkage`, 'API key del ingest revocada.');
  }, 'crm.manage'));

  // Toggle de la captura web de leads: mismo mecanismo de feature override
  // que 'crm_generic_mcp'. Requiere CRM (MCP) activo para operar.
  app.post(`${BASE}/lead-capture/toggle`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const tenantId = tenantIdOf(ctx);
    const currentlyOn = getFeatureOverride(capture.CAPTURE_FEATURE, tenantId) === true;
    setFeatureOverride(capture.CAPTURE_FEATURE, !currentlyOn, tenantId);
    audit(c, 'update', 'feature_override', 0, `Feature ${capture.CAPTURE_FEATURE} ${!currentlyOn ? 'activado' : 'desactivado'} (tenant ${tenantId}) por ${user.username}`);
    return redirectWithMessage(
      c,
      `${BASE}/linkage`,
      !currentlyOn
        ? 'Captura web de leads activada. Tu formulario público ya puede encolar leads.'
        : 'Captura web de leads apagada. El endpoint deja de aceptar envíos.'
    );
  }, 'crm.manage'));

  app.post(`${BASE}/linkage`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const body = await c.req.parseBody();
    const input = linkageInputFrom(body);
    try {
      const id = store.createClientLinkage(ctx, input);
      audit(c, 'create', 'crm_client_linkage', id, 'Vinculación de cliente creada');
      return redirectWithMessage(c, `${BASE}/linkage`, 'Vinculación agregada.');
    } catch (err) {
      return renderHtml(
        c,
        crmClientLinkagePage(user, store.listClientLinkages(ctx), undefined, err instanceof Error ? err.message : String(err), true, ingestViewOf(ctx), captureViewOf(ctx)),
        400
      );
    }
  }, 'crm.manage'));

  app.post(`${BASE}/linkage/:id`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const existing = store.getClientLinkage(ctx, id);
    if (!existing) return redirectWithMessage(c, `${BASE}/linkage`, 'Vinculación no encontrada.', true);
    const body = await c.req.parseBody();
    const input = linkageInputFrom(body);
    try {
      store.updateClientLinkage(ctx, id, input);
      audit(c, 'update', 'crm_client_linkage', id, 'Vinculación de cliente actualizada');
      return redirectWithMessage(c, `${BASE}/linkage`, 'Vinculación actualizada.');
    } catch (err) {
      return renderHtml(
        c,
        crmClientLinkagePage(user, store.listClientLinkages(ctx), { ...existing, ...input } as store.CrmClientLinkage, err instanceof Error ? err.message : String(err), true, ingestViewOf(ctx), captureViewOf(ctx)),
        400
      );
    }
  }, 'crm.manage'));

  app.post(`${BASE}/linkage/:id/delete`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'));
    const existing = store.getClientLinkage(ctx, id);
    store.deleteClientLinkage(ctx, id);
    if (existing) audit(c, 'delete', 'crm_client_linkage', id, 'Vinculación de cliente eliminada');
    return redirectWithMessage(c, `${BASE}/linkage`, existing ? 'Vinculación eliminada.' : 'Vinculación eliminada.');
  }, 'crm.manage'));

  // -------------------------------------------------------------------------
  // CRUD de conectores
  // -------------------------------------------------------------------------
  app.get(`${BASE}/new`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    return renderHtml(c, crmGenericFormPage(user));
  }, 'crm.manage'));

  app.get(`${BASE}/:id/edit`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const conn = store.getConnector(ctx, parseInt(c.req.param('id')));
    if (!conn) return c.redirect(BASE);
    const { message, isError } = messageFrom(c);
    return renderHtml(c, crmGenericFormPage(user, conn, message, isError));
  }, 'crm.manage'));

  function readConnectorInput(c: any, body: any) {
    return {
      name: String(body.name || '').trim(),
      transport: String(body.transport || 'http') as store.CrmTransport,
      baseUrl: String(body.base_url || '').trim(),
      authType: String(body.auth_type || 'none') as store.CrmAuthType,
      authToken: String(body.auth_token || '').trim(),
      toolCallPath: String(body.tool_call_path || '').trim() || undefined,
      toolCallBody: String(body.tool_call_body || 'jsonrpc') as store.CrmToolCallBody,
    };
  }

  app.post(BASE, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const body = await c.req.parseBody();
    const input = readConnectorInput(c, body);
    if (!input.name || (input.transport === 'http' && !input.baseUrl)) {
      return renderHtml(c, crmGenericFormPage(user, undefined, 'El nombre y la URL base son obligatorios.', true), 400);
    }
    const id = store.createConnector(ctx, input);
    audit(c, 'create', 'crm_mcp_connector', id, `Conector CRM genérico "${input.name}" creado`);
    return redirectWithMessage(c, `${BASE}/${id}/edit`, 'Conector creado. Probá la conexión cuando quieras.');
  }, 'crm.manage'));

  app.post(`${BASE}/:id`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const existing = store.getConnector(ctx, id);
    if (!existing) return c.redirect(BASE);
    const body = await c.req.parseBody();
    const input = readConnectorInput(c, body);
    if (!input.name || (input.transport === 'http' && !input.baseUrl)) {
      return renderHtml(c, crmGenericFormPage(user, existing, 'El nombre y la URL base son obligatorios.', true), 400);
    }
    // Token vacío en la edición = mantener el guardado.
    if (!input.authToken && existing.auth_token_encrypted) {
      input.authToken = store.connectorPlainToken(existing);
    }
    store.updateConnector(ctx, id, input);
    audit(c, 'update', 'crm_mcp_connector', id, `Conector CRM genérico "${input.name}" actualizado`);
    return redirectWithMessage(c, BASE, `Conector "${input.name}" actualizado. Si cambiaste la conexión, volvé a probarla y a mapear.`);
  }, 'crm.manage'));

  app.post(`${BASE}/:id/delete`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    store.deleteConnector(ctx, id);
    if (conn) audit(c, 'delete', 'crm_mcp_connector', id, `Conector CRM genérico "${conn.name}" eliminado`);
    return redirectWithMessage(c, BASE, conn ? `Conector "${conn.name}" eliminado.` : 'Conector eliminado.');
  }, 'crm.manage'));

  app.post(`${BASE}/:id/test`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    if (!conn) return c.redirect(BASE);
    const outcome = await service.testConnectorConnection(ctx, id);
    audit(c, outcome.ok ? 'connect' : 'connect_error', 'crm_mcp_connector', id, `Test de conexión CRM "${conn.name}"`);
    if (!outcome.ok) return redirectWithMessage(c, BASE, `La conexión con "${conn.name}" falló: ${outcome.error}`, true);
    return redirectWithMessage(
      c,
      BASE,
      `"${conn.name}" conectado: protocolo ${outcome.protocolVersion ?? '?'}, ${outcome.toolsCount ?? 0} tools, ${outcome.promptsCount ?? 0} prompts, ${outcome.resourcesCount ?? 0} recursos.`
    );
  }, 'crm.manage'));

  // -------------------------------------------------------------------------
  // Mapeo (/admin/crm-mapping/:id)
  // -------------------------------------------------------------------------
  app.get('/admin/crm-mapping/:id', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    if (!conn) return c.redirect(BASE);
    const { message, isError } = messageFrom(c);
    const sampleParam = c.req.query('sample');
    const sample = sampleParam ? JSON.parse(Buffer.from(sampleParam, 'base64url').toString('utf-8')) : null;
    return renderHtml(
      c,
      crmGenericMappingPage(
        user,
        { connector: conn, mapping: service.getMapping(conn), queue: store.listQueue(ctx, id, 20), sample, sampleVisible: !!sample },
        message,
        isError
      )
    );
  }, 'crm.view'));

  app.post('/admin/crm-mapping/:id/regenerate', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    if (!conn) return c.redirect(BASE);
    try {
      await service.generateMappingProposal(ctx, id);
      audit(c, 'update', 'crm_mcp_connector', id, `Propuesta de mapeo regenerada para "${conn.name}"`);
      return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'Propuesta generada. Revisala y confirmala; nada se ejecuta todavía.');
    } catch (err) {
      return redirectWithMessage(c, `/admin/crm-mapping/${id}`, `No se pudo generar la propuesta: ${err instanceof Error ? err.message : String(err)}`, true);
    }
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/accept-high', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    const mapping = conn ? service.getMapping(conn) : null;
    if (!conn || !mapping) return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'No hay propuesta para aceptar.', true);
    for (const em of mapping.entities) {
      for (const fp of em.fields) {
        if (fp.confidence !== 'alta') {
          fp.candidate = null;
          fp.confidence = null;
          fp.score = 0;
        }
      }
    }
    service.confirmMapping(ctx, id, mapping);
    audit(c, 'update', 'crm_mcp_connector', id, `Mapeo confirmado (solo confianza alta) para "${conn.name}"`);
    return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'Se aceptó todo lo de confianza alta y el resto quedó ignorado. Mapeo confirmado.');
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/save', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    const mapping = conn ? service.getMapping(conn) : null;
    if (!conn || !mapping) return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'No hay propuesta para guardar.', true);
    const body = await c.req.parseBody();
    const rebuilt: MappingProposal = {
      version: 1,
      generatedAt: mapping.generatedAt,
      allTools: mapping.allTools,
      entities: mapping.entities.map((em) => {
        const readTool = String(body[`tool_read_${em.entity}`] || '') || null;
        const writeTool = String(body[`tool_write_${em.entity}`] || '') || null;
        const remoteFields = em.remoteFields;
        return {
          ...em,
          readTool,
          writeTool,
          fields: em.fields.map((fp) => {
            const chosen = String(body[`map_${em.entity}_${fp.canonical}`] || '');
            const candidate = chosen || null;
            const stillValid = candidate && (remoteFields.includes(candidate) || candidate === fp.candidate);
            const score = stillValid ? fp.score : 0;
            return {
              ...fp,
              candidate: stillValid ? candidate : null,
              confidence: stillValid ? fp.confidence : null,
              score,
            };
          }),
        };
      }),
    };
    service.confirmMapping(ctx, id, rebuilt);
    audit(c, 'update', 'crm_mcp_connector', id, `Mapeo confirmado (edición manual) para "${conn.name}"`);
    return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'Mapeo guardado y confirmado. Ya podés activar la sincronización.');
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/sample', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const sample = await service.runSampleRead(ctx, id);
    return c.redirect(`/admin/crm-mapping/${id}?sample=${Buffer.from(JSON.stringify(sample), 'utf-8').toString('base64url')}`);
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/sync-flags', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    if (!conn) return c.redirect(BASE);
    const body = await c.req.parseBody();
    store.setSyncFlags(ctx, id, {
      pushEnabled: body.push_enabled === 'on',
      pullEnabled: body.pull_enabled === 'on',
      pullIntervalMin: Math.max(5, parseInt(String(body.pull_interval_min || '60')) || 60),
    });
    store.setConnectorEnabled(ctx, id, true);
    audit(c, 'update', 'crm_mcp_connector', id, `Flags de sync actualizados para "${conn.name}"`);
    return redirectWithMessage(c, `/admin/crm-mapping/${id}`, 'Preferencias de sincronización guardadas. El conector quedó activo.');
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/sync-now', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const conn = store.getConnector(ctx, id);
    if (!conn) return c.redirect(BASE);
    const counts = await service.processQueue(ctx, 20);
    return redirectWithMessage(
      c,
      `/admin/crm-mapping/${id}`,
      `Sync ejecutada: ${counts.done} ok, ${counts.retry} reintentos, ${counts.error} errores, ${counts.skipped} omitidos.`
    );
  }, 'crm.manage'));

  app.post('/admin/crm-mapping/:id/pull-now', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const id = parseInt(c.req.param('id'));
    const result = await service.pullRemoteStates(ctx, id);
    if (!result.ok) return redirectWithMessage(c, `/admin/crm-mapping/${id}`, `Pull falló: ${result.error}`, true);
    return redirectWithMessage(c, `/admin/crm-mapping/${id}`, `Pull OK: ${result.pulled ?? 0} registro(s) leídos y guardados como snapshot.`);
  }, 'crm.manage'));

  // -------------------------------------------------------------------------
  // Wizard de primer uso (rutas dedicadas, estado en la query + DB)
  // -------------------------------------------------------------------------
  app.get(`${BASE}/wizard`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const step = parseInt(c.req.query('step') || '1') || 1;
    const connectorId = parseInt(c.req.query('connector_id') || '0') || null;
    const conn = connectorId ? store.getConnector(ctx, connectorId) : undefined;
    const { message, isError } = messageFrom(c);
    const state: WizardState = {
      connectorId: conn?.id ?? null,
      step,
      testOk: conn?.status === 'connected',
      proposalReady: !!conn && conn.mapping_status !== 'none',
      confirmed: !!conn && conn.mapping_status === 'confirmed',
      connectorName: conn?.name,
    };
    return renderHtml(c, crmWizardPage(user, state, message, isError));
  }, 'crm.manage'));

  app.post(`${BASE}/wizard`, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) return c.redirect(BASE);
    const step = parseInt(c.req.query('step') || '1') || 1;
    const connectorId = parseInt(c.req.query('connector_id') || '0') || null;

    if (step === 1) {
      const body = await c.req.parseBody();
      const input = {
        name: String(body.name || '').trim(),
        transport: 'http' as const,
        baseUrl: String(body.base_url || '').trim(),
        authType: String(body.auth_type || 'none') as store.CrmAuthType,
        authToken: String(body.auth_token || '').trim(),
        toolCallBody: 'jsonrpc' as const,
      };
      if (!input.name || !input.baseUrl) {
        return renderHtml(c, crmWizardPage(user, { connectorId: null, step: 1, testOk: false, proposalReady: false, confirmed: false, testError: 'Nombre y URL base son obligatorios.' }, undefined, true), 400);
      }
      const id = store.createConnector(ctx, input);
      const outcome = await service.testConnectorConnection(ctx, id);
      audit(c, outcome.ok ? 'connect' : 'connect_error', 'crm_mcp_connector', id, `Wizard paso 1: conector "${input.name}"`);
      if (!outcome.ok) {
        return renderHtml(
          c,
          crmWizardPage(user, { connectorId: id, step: 1, testOk: false, proposalReady: false, confirmed: false, connectorName: input.name, testError: outcome.error }, 'Conector creado, pero la conexión falló. Revisá la URL y el token.', true),
          400
        );
      }
      return redirectWithMessage(c, `${BASE}/wizard?step=2&connector_id=${id}`, `Conexión OK con "${input.name}". Seguí al paso 2.`);
    }

    const conn = connectorId ? store.getConnector(ctx, connectorId) : undefined;
    if (!conn) return redirectWithMessage(c, `${BASE}/wizard?step=1`, 'Primero creá el conector en el paso 1.', true);

    if (step === 2 && c.req.query('regenerate') === '1') {
      try {
        await service.generateMappingProposal(ctx, conn.id);
        return redirectWithMessage(c, `${BASE}/wizard?step=2&connector_id=${conn.id}`, 'Propuesta generada. Revisala en la pantalla de mapeo.');
      } catch (err) {
        return redirectWithMessage(c, `${BASE}/wizard?step=2&connector_id=${conn.id}`, `No se pudo generar la propuesta: ${err instanceof Error ? err.message : String(err)}`, true);
      }
    }
    if (step === 2 && c.req.query('advance') === '1') {
      if (conn.mapping_status !== 'confirmed') {
        return redirectWithMessage(c, `${BASE}/wizard?step=2&connector_id=${conn.id}`, 'Todavía no confirmaste el mapeo: abrí la pantalla de mapeo, revisá y confirmá.', true);
      }
      return redirectWithMessage(c, `${BASE}/wizard?step=3&connector_id=${conn.id}`, 'Mapeo confirmado. Probemos de punta a punta.');
    }
    if (step === 3 && c.req.query('sample') === '1') {
      const sample = await service.runSampleRead(ctx, conn.id);
      const state: WizardState = {
        connectorId: conn.id,
        step: 3,
        testOk: conn.status === 'connected',
        proposalReady: true,
        confirmed: conn.mapping_status === 'confirmed',
        connectorName: conn.name,
        sampleOk: sample.ok,
        sampleTool: sample.tool,
        testError: sample.ok ? undefined : sample.error,
      };
      return renderHtml(c, crmWizardPage(user, state));
    }
    if (step === 3 && c.req.query('advance') === '1') {
      return redirectWithMessage(c, `${BASE}/wizard?step=4&connector_id=${conn.id}`, 'Último paso: activá la sincronización.');
    }
    if (step === 4 && c.req.query('activate') === '1') {
      if (conn.mapping_status !== 'confirmed') {
        return redirectWithMessage(c, `${BASE}/wizard?step=2&connector_id=${conn.id}`, 'Falta confirmar el mapeo antes de activar la sync.', true);
      }
      const body = await c.req.parseBody();
      store.setSyncFlags(ctx, conn.id, {
        pushEnabled: body.push_enabled === 'on',
        pullEnabled: body.pull_enabled === 'on',
      });
      store.setConnectorEnabled(ctx, conn.id, true);
      audit(c, 'update', 'crm_mcp_connector', conn.id, `Sincronización activada vía wizard para "${conn.name}"`);
      return redirectWithMessage(c, `${BASE}/wizard?step=4&connector_id=${conn.id}`, 'Sincronización activada. Los leads calificados se van a encolar y enviar.');
    }
    return c.redirect(`${BASE}/wizard?step=${step}&connector_id=${conn.id}`);
  }, 'crm.manage'));

  // -------------------------------------------------------------------------
  // Endpoint JSON: encolar un lead calificado para push
  // -------------------------------------------------------------------------
  app.post('/admin/api/crm/leads', requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    if (!service.isCrmGenericEnabled(ctx)) {
      return c.json({ ok: false, error: 'Función CRM (MCP) apagada para este tenant.' }, 403);
    }
    let body: any;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'JSON inválido.' }, 400);
    }
    const connectorId = parseInt(String(body.connector_id ?? '0'));
    const lead = body.lead as CanonicalLead | undefined;
    if (!connectorId || !lead || !lead.id) {
      return c.json({ ok: false, error: 'Faltan connector_id y/o lead.id.' }, 400);
    }
    const conn = store.getConnector(ctx, connectorId);
    if (!conn) return c.json({ ok: false, error: 'Conector no encontrado.' }, 404);
    if (!conn.push_enabled || conn.mapping_status !== 'confirmed') {
      return c.json({ ok: false, error: 'El push no está activo o el mapeo no está confirmado.' }, 409);
    }
    const { inserted, idempotencyKey } = service.enqueueQualifiedLead(ctx, connectorId, lead);
    audit(c, 'create', 'crm_sync_queue', 0, `Lead "${lead.id}" encolado para push (connector ${connectorId})`);
    return c.json({ ok: true, queued: inserted, idempotency_key: idempotencyKey });
  }, 'crm.manage'));
}

// ---------------------------------------------------------------------------
// Ingest M2M (machine-to-machine): POST /api/v1/crm/leads/ingest
//
// Endpoint PÚBLICO (sin sesión) para que SgChat u otro sistema empuje leads
// en el contrato canonical v1. Auth por header X-Reteia-Api-Key contra la key
// cifrada del tenant (una sola activa por tenant). Todo detrás del feature
// flag crm_generic_mcp: flag OFF = 403, igual que el endpoint admin.
// ---------------------------------------------------------------------------

export function registerCrmIngestRoute(app: Hono): void {
  app.post('/api/v1/crm/leads/ingest', async (c: any) => {
    // 1. Auth por API key (la key ES la credencial y determina el tenant).
    const apiKey = (c.req.header('X-Reteia-Api-Key') ?? '').trim();
    if (!apiKey) {
      return c.json({ ok: false, error: 'Falta el header X-Reteia-Api-Key.' }, 401);
    }
    const keyRecord = store.verifyIngestApiKey(apiKey);
    if (!keyRecord) {
      return c.json({ ok: false, error: 'API key inválida o revocada.' }, 401);
    }
    const ctx: TenantContext = { tenantId: keyRecord.tenant_id, partnerId: null, isOwner: false };

    // 2. Feature flag por tenant (fail-closed, OFF por default).
    if (!service.isCrmGenericEnabled(ctx)) {
      return c.json({ ok: false, error: 'Función CRM (MCP) apagada para este tenant.' }, 403);
    }

    // 3. Payload canonical v1.
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'JSON inválido.' }, 400);
    }
    let parsed: ingest.ParsedIngest;
    try {
      parsed = ingest.parseIngestBody(body);
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 422);
    }

    // 4. Conector destino: el del payload o el confirmado por defecto del tenant.
    let connector: store.CrmMcpConnector | undefined;
    if (parsed.connectorId) {
      connector = store.getConnector(ctx, parsed.connectorId);
      if (!connector) return c.json({ ok: false, error: 'Conector no encontrado en este tenant.' }, 404);
    } else {
      connector = store.getDefaultIngestConnector(ctx);
      if (!connector) {
        return c.json(
          { ok: false, error: 'No hay un conector activo con mapeo confirmado en este tenant. Pasá connector_id o confirmá el mapeo de un conector.' },
          404
        );
      }
    }
    if (connector.mapping_status !== 'confirmed') {
      return c.json({ ok: false, error: `El mapeo del conector "${connector.name}" no está confirmado: no se puede encolar.` }, 409);
    }

    // 5. Linkage triple (opcional): upsert por conversación de SgChat.
    if (parsed.linkage) {
      try {
        store.upsertClientLinkage(ctx, parsed.linkage);
      } catch (err) {
        return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 422);
      }
    }

    // 6. Encolar (idempotente: UNIQUE(tenant_id, idempotency_key) en la cola).
    const { inserted, idempotencyKey } = service.enqueueQualifiedLead(ctx, connector.id, parsed.lead, {
      externalId: parsed.externalId ?? undefined,
    });
    if (!inserted) {
      return c.json({ ok: true, queued: false, duplicate: true, idempotency_key: idempotencyKey }, 200);
    }
    return c.json({ ok: true, queued: true, idempotency_key: idempotencyKey }, 202);
  });
}

// ---------------------------------------------------------------------------
// Captura web de leads: POST /api/v1/leads/capture
//
// Endpoint PÚBLICO y anónimo para que un formulario web de la landing mande
// leads directo a la cola de sync. Sin sesión ni API key (es un formulario
// abierto); anti-bots por honeypot ('website'/'url' tiene que venir vacío).
// La landing es del dueño del panel: siempre opera sobre el tenant owner
// ('default'). Nunca loguea el payload (tiene datos personales). Después de
// encolar, opcionalmente avisa por email vía `lead_notify` (CW-143, fail-open).
//
// Fail-closed: exige 'lead_web_capture' Y 'crm_generic_mcp' ON para el tenant
// owner; si falta cualquiera, responde 403 igual que el endpoint admin.
// ---------------------------------------------------------------------------

export function registerLeadCaptureRoute(app: Hono): void {
  // Preflight CORS: el formulario de la landing hace fetch cross-origin con
  // Content-Type: application/json, que dispara preflight en el browser.
  // Sin este handler el formulario falla SIEMPRE en browsers aunque el POST
  // sea correcto (curl no lo detecta: no hace preflight).
  app.options('/api/v1/leads/capture', (c: any) => {
    const corsOrigin = capture.resolveCaptureCorsOrigin(c.req.header('Origin'));
    if (!corsOrigin) return c.body(null, 403);
    c.header('Access-Control-Allow-Origin', corsOrigin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    c.header('Access-Control-Max-Age', '86400');
    return c.body(null, 204);
  });

  app.post('/api/v1/leads/capture', async (c: any) => {
    const corsOrigin = capture.resolveCaptureCorsOrigin(c.req.header('Origin'));
    if (corsOrigin) {
      c.header('Access-Control-Allow-Origin', corsOrigin);
      c.header('Vary', 'Origin');
    }
    // 1. Payload del formulario (no se loguea: contiene datos personales).
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: 'JSON inválido.' }, 400);
    }
    let parsed: capture.ParsedCapture;
    try {
      parsed = capture.parseCaptureBody(body);
    } catch (err) {
      // 422 también para honeypots llenos, con mensaje genérico.
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 422);
    }

    // 2. Feature flags del tenant owner (la landing pública es del dueño).
    const ctx: TenantContext = { tenantId: 'default', partnerId: null, isOwner: false };
    if (!capture.isCaptureEnabled(ctx)) {
      return c.json({ ok: false, error: 'Captura web de leads apagada.' }, 403);
    }

    // 3. Conector destino: el del payload o el confirmado por defecto (misma
    //    lógica que el ingest M2M).
    let connector: store.CrmMcpConnector | undefined;
    if (parsed.connectorId) {
      connector = store.getConnector(ctx, parsed.connectorId);
      if (!connector) return c.json({ ok: false, error: 'Conector no encontrado en este tenant.' }, 404);
    } else {
      connector = store.getDefaultIngestConnector(ctx);
      if (!connector) {
        return c.json(
          { ok: false, error: 'No hay un conector activo con mapeo confirmado en este tenant. Pasá connector_id o confirmá el mapeo de un conector.' },
          404
        );
      }
    }
    if (connector.mapping_status !== 'confirmed') {
      return c.json({ ok: false, error: `El mapeo del conector "${connector.name}" no está confirmado: no se puede encolar.` }, 409);
    }

    // 4. Encolar (idempotente; la clave de dedup se genera server-side).
    const lead = capture.buildCaptureLead(parsed);
    const { inserted, idempotencyKey } = service.enqueueQualifiedLead(ctx, connector.id, lead);
    if (!inserted) {
      return c.json({ ok: true, queued: false, duplicate: true, idempotency_key: idempotencyKey }, 200);
    }
    // 5. Aviso (CW-144): SOLO después de aceptar/encolar, solo si
    //    `lead_notify` está ON para el tenant owner, fail-open (un fallo del
    //    aviso nunca rompe la captura que ya devolvió 202). Con SgChat
    //    integrado avisa por el chat; si no, por email a responsables del área.
    capture.maybeNotifyLeadCaptured(parsed, { tenantId: ctx.tenantId || 'default' });
    return c.json({ ok: true, queued: true, idempotency_key: idempotencyKey }, 202);
  });
}

// ---------------------------------------------------------------------------
// ABM de responsables de área de leads (CW-144). Mismo RBAC que el ABM de
// suscripciones de email: permiso 'email.edit'.
// ---------------------------------------------------------------------------

const RESPONSIBLES_BASE = '/admin/responsibles';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function responsibleAreasFromBody(body: Record<string, unknown>): string[] {
  const raw = body.areas;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.map(String).filter(v => isLeadArea(v));
}

export function registerLeadResponsiblesRoutes(
  app: Hono,
  requireAuth: any,
  renderHtml: (c: any, html: string, status?: number) => Response
) {
  app.get(RESPONSIBLES_BASE, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    const { message, isError } = messageFrom(c);
    return renderHtml(c, leadResponsiblesListPage(user, getAllLeadResponsibles(tenantIdOf(ctx)), message, isError));
  }, 'email.edit'));

  app.get(`${RESPONSIBLES_BASE}/new`, requireAuth(async (c: any, user: any) => {
    return renderHtml(c, leadResponsibleFormPage(user));
  }, 'email.edit'));

  app.get(`${RESPONSIBLES_BASE}/:id/edit`, requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const existing = getLeadResponsibleById(id);
    if (!existing) return redirectWithMessage(c, RESPONSIBLES_BASE, 'Responsable no encontrado.', true);
    return renderHtml(c, leadResponsibleFormPage(user, existing));
  }, 'email.edit'));

  app.post(RESPONSIBLES_BASE, requireAuth(async (c: any, user: any) => {
    const ctx = getTenantContext(c);
    const body = await c.req.parseBody({ all: true });
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const areas = responsibleAreasFromBody(body as Record<string, unknown>);
    if (!name || !email) {
      return renderHtml(c, leadResponsibleFormPage(user, undefined, 'El nombre y el email son obligatorios.', true), 422);
    }
    if (!EMAIL_RE.test(email)) {
      return renderHtml(c, leadResponsibleFormPage(user, undefined, 'El email no tiene un formato válido.', true), 422);
    }
    const created = createLeadResponsible(tenantIdOf(ctx), { name, email, areas });
    audit(c, 'create', 'lead_responsible', created.id, `Responsable "${name}" <${email}> creado (áreas: ${areas.join(', ') || 'ninguna'})`);
    return redirectWithMessage(c, RESPONSIBLES_BASE, `Responsable "${name}" agregado.`);
  }, 'email.edit'));

  app.post(`${RESPONSIBLES_BASE}/:id`, requireAuth(async (c: any, user: any) => {
    const id = parseInt(c.req.param('id'));
    const existing = getLeadResponsibleById(id);
    if (!existing) return redirectWithMessage(c, RESPONSIBLES_BASE, 'Responsable no encontrado.', true);
    const body = await c.req.parseBody({ all: true });
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const areas = responsibleAreasFromBody(body as Record<string, unknown>);
    if (!name || !email) {
      return renderHtml(c, leadResponsibleFormPage(user, existing, 'El nombre y el email son obligatorios.', true), 422);
    }
    if (!EMAIL_RE.test(email)) {
      return renderHtml(c, leadResponsibleFormPage(user, existing, 'El email no tiene un formato válido.', true), 422);
    }
    updateLeadResponsible(id, { name, email, areas });
    audit(c, 'update', 'lead_responsible', id, `Responsable "${name}" <${email}> actualizado (áreas: ${areas.join(', ') || 'ninguna'})`);
    return redirectWithMessage(c, RESPONSIBLES_BASE, `Responsable "${name}" actualizado.`);
  }, 'email.edit'));

  app.post(`${RESPONSIBLES_BASE}/:id/toggle`, requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const existing = getLeadResponsibleById(id);
    if (existing) {
      updateLeadResponsible(id, { active: !existing.active });
      audit(c, 'update', 'lead_responsible', id, `Responsable "${existing.name}" ${existing.active ? 'desactivado' : 'activado'}`);
    }
    return redirectWithMessage(c, RESPONSIBLES_BASE, existing ? (existing.active ? 'Responsable desactivado.' : 'Responsable activado.') : 'Responsable no encontrado.', !existing);
  }, 'email.edit'));

  app.post(`${RESPONSIBLES_BASE}/:id/delete`, requireAuth(async (c: any, _user: any) => {
    const id = parseInt(c.req.param('id'));
    const existing = getLeadResponsibleById(id);
    deleteLeadResponsible(id);
    if (existing) audit(c, 'delete', 'lead_responsible', id, `Responsable "${existing.name}" <${existing.email}> eliminado`);
    return redirectWithMessage(c, RESPONSIBLES_BASE, existing ? `Responsable "${existing.name}" eliminado.` : 'Responsable no encontrado.', !existing);
  }, 'email.edit'));
}
