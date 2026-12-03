/**
 * matching.test.ts - Motor heurístico de introspección y mapeo del CRM genérico vía MCP.
 */
import { describe, it, expect } from 'bun:test';
import {
  normalize,
  extractInputFields,
  scoreFieldCandidate,
  selectToolsForEntity,
  proposeMapping,
  mapLeadToRemotePayload,
  isMappingConfirmed,
  type MappingProposal,
} from './matching';
import { CANONICAL_ENTITY_BY_ID } from './canonical';
import type { McpToolInfo } from '../mcp/client';

const lead = CANONICAL_ENTITY_BY_ID['lead'];

describe('normalize', () => {
  it('limpia mayúsculas, guiones y espacios', () => {
    expect(normalize('Hs_Lead-Score')).toBe('hsleadscore');
    expect(normalize('EMAIL')).toBe('email');
    expect(normalize('  Telefono ')).toBe('telefono');
  });
});

describe('extractInputFields', () => {
  it('lee properties y required de un JSON Schema', () => {
    const fields = extractInputFields({
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Email' },
        phone: { type: 'string' },
        score: { type: 'number' },
      },
      required: ['email'],
    });
    expect(fields).toHaveLength(3);
    expect(fields.find((f) => f.name === 'email')?.required).toBe(true);
    expect(fields.find((f) => f.name === 'phone')?.required).toBe(false);
  });

  it('devuelve lista vacía con schema ausente o sin properties', () => {
    expect(extractInputFields(undefined)).toEqual([]);
    expect(extractInputFields({ type: 'object' })).toEqual([]);
  });
});

describe('scoreFieldCandidate', () => {
  it('match exacto vale 1.0', () => {
    expect(scoreFieldCandidate(lead.fields.find((f) => f.key === 'email')!, 'email', 'string')).toBe(1);
  });

  it('sinónimo vale 0.85 (+ bonus por tipo compatible)', () => {
    const nombre = lead.fields.find((f) => f.key === 'nombre')!;
    expect(scoreFieldCandidate(nombre, 'fullname', 'string')).toBe(0.9);
  });

  it('contains vale 0.6: ruido tipo prefijo de plataforma', () => {
    const score = lead.fields.find((f) => f.key === 'score')!;
    expect(scoreFieldCandidate(score, 'hs_lead_score', 'number')).toBe(0.65);
  });

  it('sin coincidencia vale 0', () => {
    const email = lead.fields.find((f) => f.key === 'email')!;
    expect(scoreFieldCandidate(email, 'zzzzqqqq', 'string')).toBe(0);
  });
});

describe('selectToolsForEntity', () => {
  const tools: McpToolInfo[] = [
    { name: 'list_leads', inputSchema: { properties: { limit: { type: 'number' } } } },
    { name: 'search_leads', inputSchema: {} },
    { name: 'create_lead', inputSchema: { properties: { email: { type: 'string' } }, required: ['email'] } },
    { name: 'update_lead', inputSchema: {} },
    { name: 'unrelated_ping', inputSchema: {} },
  ];

  it('elige la tool de lectura y escritura más probable para lead', () => {
    const { read, write } = selectToolsForEntity(lead, tools);
    expect(read?.name).toBe('list_leads');
    expect(write?.name).toBe('create_lead');
  });

  it('devuelve null cuando ninguna tool menciona la entidad', () => {
    const { read, write } = selectToolsForEntity(CANONICAL_ENTITY_BY_ID['oportunidad'], tools);
    expect(read).toBeNull();
    expect(write).toBeNull();
  });
});

function fakeTools(): McpToolInfo[] {
  return [
    {
      name: 'list_leads',
      inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
    },
    {
      name: 'create_lead',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          email: { type: 'string' },
          phone: { type: 'string' },
          lead_score: { type: 'number' },
          source: { type: 'string' },
          x_ext_lead_ref: { type: 'string' },
        },
        required: ['email'],
      },
    },
  ];
}

describe('proposeMapping', () => {
  it('propone campos con confianza y marca el estado como propuesta', () => {
    const proposal = proposeMapping(fakeTools());
    expect(proposal.version).toBe(1);
    const leadEm = proposal.entities.find((e) => e.entity === 'lead')!;
    expect(leadEm.readTool).toBe('list_leads');
    expect(leadEm.writeTool).toBe('create_lead');
    const email = leadEm.fields.find((f) => f.canonical === 'email')!;
    expect(email.candidate).toBe('email');
    expect(email.confidence).toBe('alta');
    const nombre = leadEm.fields.find((f) => f.canonical === 'nombre')!;
    expect(nombre.candidate).toBe('name');
    expect(nombre.confidence).toBe('alta');
    const notas = leadEm.fields.find((f) => f.canonical === 'notas')!;
    expect(notas.candidate).toBeNull();
    expect(notas.confidence).toBeNull();
    // No se marca como confirmado: propone, nunca decide.
    expect(isMappingConfirmed(proposal)).toBe(false);
  });

  it('con tools sin coincidencia propone todo vacío sin romper', () => {
    const proposal = proposeMapping([{ name: 'ping', inputSchema: {} }]);
    const leadEm = proposal.entities.find((e) => e.entity === 'lead')!;
    expect(leadEm.readTool).toBeNull();
    expect(leadEm.fields.every((f) => f.candidate === null)).toBe(true);
  });
});

describe('mapLeadToRemotePayload', () => {
  it('traduce el lead canónico con el mapeo confirmado', () => {
    const proposal = proposeMapping(fakeTools());
    const confirmed = { ...proposal, confirmedAt: new Date().toISOString() };
    const payload = mapLeadToRemotePayload(confirmed, {
      id: 'lead-1',
      nombre: 'Ana Pérez',
      email: 'ana@ejemplo.com',
      telefono: '+54 9 11 5555 5555',
      score: 82,
    });
    expect(payload).toEqual({
      name: 'Ana Pérez',
      email: 'ana@ejemplo.com',
      phone: '+54 9 11 5555 5555',
      lead_score: 82,
    });
  });

  it('propone x_ext_lead_ref contra el canónico id_externo', () => {
    const proposal = proposeMapping(fakeTools());
    const leadEm = proposal.entities.find((e) => e.entity === 'lead')!;
    const ext = leadEm.fields.find((f) => f.canonical === 'id_externo')!;
    expect(ext.candidate).toBe('x_ext_lead_ref');
    expect(ext.confidence).toBe('alta');
  });

  it('external_id va al campo remoto mapeado, sin passthrough duplicado', () => {
    const proposal = proposeMapping(fakeTools());
    const confirmed = { ...proposal, confirmedAt: new Date().toISOString() };
    const payload = mapLeadToRemotePayload(confirmed, {
      id: 'lead-1',
      nombre: 'Ana Pérez',
      external_id: 'sgchat:uuid-1',
    });
    expect(payload['x_ext_lead_ref']).toBe('sgchat:uuid-1');
    expect(payload['external_id']).toBeUndefined();
  });
});
