/**
 * agui-events.test.ts - Unit tests for the AG-UI parser + run-state reducer.
 *
 * Covers the contract's shell_render_rule: valid events of every contract
 * type render, unknown types are skipped silently, malformed payloads never
 * crash, and a truncated sequence (no terminal event) becomes 'interrupted'.
 */

import { describe, expect, test } from 'bun:test';
import {
  AGENTIC_CONTRACT_TYPES,
  AGUI_BASELINE_TYPES,
  applyAguiEvent,
  createRunState,
  isKnownAguiEventType,
  markRunInterruptedIfStale,
  parseAguiEventLine,
  type AguiRunState,
} from './agui-events';

function feed(state: AguiRunState, line: string): AguiRunState {
  const evt = parseAguiEventLine(line);
  if (evt) applyAguiEvent(state, evt);
  return state;
}

describe('parseAguiEventLine', () => {
  test('parses a valid event', () => {
    const evt = parseAguiEventLine('{"type":"RUN_STARTED","run_id":"abc"}');
    expect(evt).not.toBeNull();
    expect(evt!.type).toBe('RUN_STARTED');
    expect(evt!.run_id).toBe('abc');
  });

  test('tolerates SSE data: framing', () => {
    const evt = parseAguiEventLine('data: {"type":"RUN_FINISHED"}');
    expect(evt).not.toBeNull();
    expect(evt!.type).toBe('RUN_FINISHED');
  });

  test('returns null on broken JSON (controlled skip, never crash)', () => {
    expect(parseAguiEventLine('{"type":"RUN_STARTED",')).toBeNull();
    expect(parseAguiEventLine('not json at all')).toBeNull();
  });

  test('returns null on non-object payloads and missing type', () => {
    expect(parseAguiEventLine('"just a string"')).toBeNull();
    expect(parseAguiEventLine('[1,2,3]')).toBeNull();
    expect(parseAguiEventLine('{"no_type":true}')).toBeNull();
    expect(parseAguiEventLine('')).toBeNull();
    expect(parseAguiEventLine('   ')).toBeNull();
  });

  test('returns unknown-but-valid types (reducer decides to skip)', () => {
    const evt = parseAguiEventLine('{"type":"agentic.node_started","node_id":"n1"}');
    expect(evt).not.toBeNull();
    expect(isKnownAguiEventType(evt!.type)).toBe(false);
  });
});

describe('known event types', () => {
  test('covers every contract type and the baseline sequence', () => {
    for (const t of AGENTIC_CONTRACT_TYPES) expect(isKnownAguiEventType(t)).toBe(true);
    for (const t of AGUI_BASELINE_TYPES) expect(isKnownAguiEventType(t)).toBe(true);
    expect(isKnownAguiEventType('agentic.node_started')).toBe(false);
    expect(isKnownAguiEventType('STATE_SNAPSHOT')).toBe(false);
    expect(isKnownAguiEventType('')).toBe(false);
  });
});

describe('run sequence', () => {
  test('renders the full contract flow: plan -> tools -> text -> finished', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"run-1"}');
    feed(state, '{"type":"agentic.plan","plan_id":"p1","difficulty_tier":"NORMAL","steps":[{"step_id":"s1","title":"Investigar","depends_on":[],"tool_hint":"search"},{"step_id":"s2","title":"Redactar","depends_on":["s1"]}]}');
    feed(state, '{"type":"TOOL_CALL_START","toolCallId":"t1","toolCallName":"search"}');
    feed(state, '{"type":"TOOL_CALL_ARGS","toolCallId":"t1","delta":"{\\"q\\":\\"reteia\\"}"}');
    feed(state, '{"type":"TOOL_CALL_END","toolCallId":"t1","result":"3 resultados"}');
    feed(state, '{"type":"TEXT_MESSAGE_CONTENT","delta":"Hola "}');
    feed(state, '{"type":"TEXT_MESSAGE_CONTENT","delta":"mundo"}');
    feed(state, '{"type":"REASONING_CONTENT","delta":"pienso"}');
    feed(state, '{"type":"RUN_FINISHED"}');

    expect(state.status).toBe('finished');
    expect(state.runId).toBe('run-1');
    expect(state.plan?.planId).toBe('p1');
    expect(state.plan?.difficultyTier).toBe('NORMAL');
    expect(state.plan?.steps).toHaveLength(2);
    expect(state.plan?.steps[1].dependsOn).toEqual(['s1']);
    expect(state.toolCalls).toHaveLength(1);
    expect(state.toolCalls[0].status).toBe('done');
    expect(state.toolCalls[0].args).toContain('reteia');
    expect(state.toolCalls[0].result).toBe('3 resultados');
    expect(state.text).toBe('Hola mundo');
    expect(state.reasoning).toBe('pienso');
  });

  test('RUN_ERROR marks the run as error with the message', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"run-2"}');
    feed(state, '{"type":"RUN_ERROR","message":"budget_exhausted"}');
    expect(state.status).toBe('error');
    expect(state.error).toBe('budget_exhausted');
  });

  test('a new RUN_STARTED with a different run_id resets the surface', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"run-a"}');
    feed(state, '{"type":"TEXT_MESSAGE_CONTENT","delta":"viejo"}');
    feed(state, '{"type":"RUN_FINISHED"}');
    feed(state, '{"type":"RUN_STARTED","run_id":"run-b"}');
    expect(state.status).toBe('running');
    expect(state.text).toBe('');
    expect(state.runId).toBe('run-b');
  });
});

describe('contract extension events', () => {
  test('agentic.reflect / replan / abstain / handoff / team / synthesis all render', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"r"}');
    feed(state, '{"type":"agentic.reflect","run_id":"r","verdict":"REVISE","cohens_kappa":0.81,"reasons":["tono","fuentes"]}');
    feed(state, '{"type":"agentic.replan","run_id":"r","attempt":1,"delta":"agregar fuente primaria"}');
    feed(state, '{"type":"agentic.abstain","run_id":"r","confidence":0.32,"threshold":0.55,"escalate_to":"HUMAN"}');
    feed(state, '{"type":"agentic.team","team_id":"tm1","members":["planner","writer"],"max_members":3,"max_hops":4,"max_fanout":3}');
    feed(state, '{"type":"agentic.handoff","from_agent":"planner","to_agent":"writer","context_refs":["bb.1"],"reason":"turno de redaccion"}');
    feed(state, '{"type":"agentic.synthesis","run_id":"r","sources":["r1","r2"],"artifact_refs":["art.1"],"self_consistency_n":3}');

    expect(state.reflects).toHaveLength(1);
    expect(state.reflects[0].verdict).toBe('REVISE');
    expect(state.reflects[0].cohensKappa).toBe(0.81);
    expect(state.reflects[0].reasons).toEqual(['tono', 'fuentes']);
    expect(state.replans[0]).toEqual({ attempt: 1, delta: 'agregar fuente primaria' });
    expect(state.abstains[0].confidence).toBe(0.32);
    expect(state.abstains[0].escalateTo).toBe('HUMAN');
    expect(state.team?.members).toEqual(['planner', 'writer']);
    expect(state.team?.maxHops).toBe(4);
    expect(state.handoffs[0].to).toBe('writer');
    expect(state.synthesis?.selfConsistencyN).toBe(3);
    expect(state.synthesis?.artifactRefs).toEqual(['art.1']);
  });

  test('malformed contract payloads degrade instead of crashing', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"r"}');
    feed(state, '{"type":"agentic.plan","steps":"not-an-array","difficulty_tier":42}');
    feed(state, '{"type":"agentic.reflect","verdict":123,"cohens_kappa":"alto"}');
    feed(state, '{"type":"agentic.abstain"}');
    expect(state.plan?.steps).toEqual([]);
    expect(state.plan?.difficultyTier).toBe('42');
    expect(state.reflects[0].verdict).toBe('123');
    expect(state.reflects[0].cohensKappa).toBeNull();
    expect(state.abstains[0].confidence).toBeNull();
    expect(state.status).toBe('running');
  });
});

describe('shell_render_rule', () => {
  test('unknown event types are skipped silently (no crash, state untouched)', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"r"}');
    const before = state.eventCount;
    feed(state, '{"type":"agentic.node_started","node_id":"n1"}');
    feed(state, '{"type":"STATE_SNAPSHOT","snapshot":{}}');
    feed(state, '{"type":"completely.made_up","x":1}');
    expect(state.eventCount).toBe(before);
    expect(state.status).toBe('running');
  });

  test('broken JSON lines in the middle of the stream do not break the render', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"r"}');
    feed(state, '{"broken":');
    feed(state, 'garbage');
    feed(state, '{"type":"TEXT_MESSAGE_CONTENT","delta":"sigo vivo"}');
    expect(state.text).toBe('sigo vivo');
  });
});

describe('truncated sequence', () => {
  test('RUN_STARTED without a terminal event becomes interrupted after the timeout', () => {
    const state = createRunState();
    feed(state, '{"type":"RUN_STARTED","run_id":"r"}');
    const startedAt = state.startedAt!;
    expect(markRunInterruptedIfStale(state, startedAt + 10_000, 60_000)).toBe(false);
    expect(state.status).toBe('running');
    expect(markRunInterruptedIfStale(state, startedAt + 61_000, 60_000)).toBe(true);
    expect(state.status).toBe('interrupted');
  });

  test('finished and idle runs are never flagged interrupted', () => {
    const done = createRunState();
    feed(done, '{"type":"RUN_STARTED","run_id":"r"}');
    feed(done, '{"type":"RUN_FINISHED"}');
    expect(markRunInterruptedIfStale(done, Date.now() + 999_999, 60_000)).toBe(false);
    expect(done.status).toBe('finished');

    const idle = createRunState();
    expect(markRunInterruptedIfStale(idle, Date.now() + 999_999, 60_000)).toBe(false);
    expect(idle.status).toBe('idle');
  });
});
