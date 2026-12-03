(() => {
  // src/agents/agui-events.ts
  var AGENTIC_CONTRACT_TYPES = [
    "agentic.plan",
    "agentic.reflect",
    "agentic.replan",
    "agentic.abstain",
    "agentic.team",
    "agentic.handoff",
    "agentic.synthesis"
  ];
  var AGUI_BASELINE_TYPES = [
    "RUN_STARTED",
    "RUN_FINISHED",
    "RUN_ERROR",
    "TOOL_CALL_START",
    "TOOL_CALL_ARGS",
    "TOOL_CALL_END",
    "TEXT_MESSAGE_START",
    "TEXT_MESSAGE_CONTENT",
    "TEXT_MESSAGE_END",
    "REASONING_START",
    "REASONING_CONTENT",
    "REASONING_END"
  ];
  var KNOWN_TYPES = new Set([...AGENTIC_CONTRACT_TYPES, ...AGUI_BASELINE_TYPES]);
  function parseAguiEventLine(line) {
    if (typeof line !== "string")
      return null;
    let body = line.trim();
    if (!body)
      return null;
    if (body.startsWith("data:"))
      body = body.slice(5).trimStart();
    if (!body || body.startsWith(":"))
      return null;
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      return null;
    const evt = parsed;
    if (typeof evt.type !== "string" || evt.type.length === 0 || evt.type.length > 200)
      return null;
    return evt;
  }
  function isKnownAguiEventType(type) {
    return KNOWN_TYPES.has(type);
  }
  var DEFAULT_RUN_TIMEOUT_MS = 60000;
  function createRunState() {
    return {
      runId: null,
      status: "idle",
      startedAt: null,
      finishedAt: null,
      error: null,
      text: "",
      reasoning: "",
      plan: null,
      toolCalls: [],
      reflects: [],
      replans: [],
      abstains: [],
      team: null,
      handoffs: [],
      synthesis: null,
      eventCount: 0
    };
  }
  function str(v, fallback = "") {
    if (typeof v === "string")
      return v;
    if (typeof v === "number" || typeof v === "boolean")
      return String(v);
    return fallback;
  }
  function numOrNull(v) {
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  }
  function strArray(v) {
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  }
  function sanitizeSteps(v) {
    if (!Array.isArray(v))
      return [];
    const steps = [];
    for (const raw of v) {
      if (typeof raw !== "object" || raw === null)
        continue;
      const s = raw;
      steps.push({
        stepId: str(s.step_id, `step-${steps.length + 1}`),
        title: str(s.title, "(sin título)"),
        dependsOn: strArray(s.depends_on),
        toolHint: typeof s.tool_hint === "string" ? s.tool_hint : undefined
      });
      if (steps.length >= 100)
        break;
    }
    return steps;
  }
  function findToolCall(state, id) {
    return state.toolCalls.find((tc) => tc.id === id);
  }
  function applyAguiEvent(state, event) {
    if (!event || typeof event.type !== "string")
      return state;
    if (!isKnownAguiEventType(event.type))
      return state;
    switch (event.type) {
      case "RUN_STARTED": {
        const runId = str(event.run_id) || str(event.runId) || state.runId;
        if (state.runId && runId && state.runId !== runId) {
          const keepRunId = runId;
          Object.assign(state, createRunState(), { runId: keepRunId });
        }
        state.runId = runId || state.runId;
        state.status = "running";
        if (state.startedAt === null)
          state.startedAt = Date.now();
        state.error = null;
        state.eventCount += 1;
        return state;
      }
      case "RUN_FINISHED":
        state.status = "finished";
        state.finishedAt = Date.now();
        state.eventCount += 1;
        return state;
      case "RUN_ERROR":
        state.status = "error";
        state.finishedAt = Date.now();
        state.error = str(event.message) || str(event.error) || "Error desconocido";
        state.eventCount += 1;
        return state;
      case "TOOL_CALL_START": {
        const id = str(event.toolCallId) || `tc-${state.toolCalls.length + 1}`;
        if (!findToolCall(state, id)) {
          state.toolCalls.push({
            id,
            name: str(event.toolCallName) || "tool",
            args: "",
            status: "running",
            result: ""
          });
        }
        state.eventCount += 1;
        return state;
      }
      case "TOOL_CALL_ARGS": {
        const tc = findToolCall(state, str(event.toolCallId));
        if (tc)
          tc.args += str(event.delta) || str(event.args);
        state.eventCount += 1;
        return state;
      }
      case "TOOL_CALL_END": {
        const tc = findToolCall(state, str(event.toolCallId));
        if (tc) {
          tc.status = event.error ? "error" : "done";
          tc.result = str(event.result) || str(event.error);
        }
        state.eventCount += 1;
        return state;
      }
      case "TEXT_MESSAGE_CONTENT":
        state.text += str(event.delta) || str(event.text);
        state.eventCount += 1;
        return state;
      case "REASONING_CONTENT":
        state.reasoning += str(event.delta) || str(event.text);
        state.eventCount += 1;
        return state;
      case "TEXT_MESSAGE_START":
      case "TEXT_MESSAGE_END":
      case "REASONING_START":
      case "REASONING_END":
        state.eventCount += 1;
        return state;
      case "agentic.plan":
        state.plan = {
          planId: str(event.plan_id, "plan"),
          difficultyTier: str(event.difficulty_tier, ""),
          steps: sanitizeSteps(event.steps)
        };
        state.eventCount += 1;
        return state;
      case "agentic.reflect":
        state.reflects.push({
          verdict: str(event.verdict, "REVISE"),
          cohensKappa: numOrNull(event.cohens_kappa),
          reasons: strArray(event.reasons)
        });
        state.eventCount += 1;
        return state;
      case "agentic.replan":
        state.replans.push({
          attempt: numOrNull(event.attempt) ?? 1,
          delta: str(event.delta)
        });
        state.eventCount += 1;
        return state;
      case "agentic.abstain":
        state.abstains.push({
          confidence: numOrNull(event.confidence),
          threshold: numOrNull(event.threshold),
          escalateTo: str(event.escalate_to, "HUMAN")
        });
        state.eventCount += 1;
        return state;
      case "agentic.team":
        state.team = {
          teamId: str(event.team_id, "team"),
          members: strArray(event.members),
          maxMembers: numOrNull(event.max_members),
          maxHops: numOrNull(event.max_hops),
          maxFanout: numOrNull(event.max_fanout)
        };
        state.eventCount += 1;
        return state;
      case "agentic.handoff":
        state.handoffs.push({
          from: str(event.from_agent),
          to: str(event.to_agent),
          reason: str(event.reason)
        });
        state.eventCount += 1;
        return state;
      case "agentic.synthesis":
        state.synthesis = {
          runId: str(event.run_id),
          sources: strArray(event.sources),
          artifactRefs: strArray(event.artifact_refs),
          selfConsistencyN: numOrNull(event.self_consistency_n)
        };
        state.eventCount += 1;
        return state;
      default:
        return state;
    }
  }
  function markRunInterruptedIfStale(state, now = Date.now(), timeoutMs = DEFAULT_RUN_TIMEOUT_MS) {
    if (state.status !== "running" || state.startedAt === null)
      return false;
    if (now - state.startedAt < timeoutMs)
      return false;
    state.status = "interrupted";
    state.finishedAt = now;
    return true;
  }

  // src/agents/agui-monitor-client.ts
  var STATUS_LABELS = {
    connecting: "Conectando…",
    connected: "Conectado",
    reconnecting: "Reconectando…",
    error: "Error de conexión",
    disabled: "Monitor apagado"
  };
  var RUN_LABELS = {
    idle: "Inactivo",
    running: "En curso",
    finished: "Finalizado",
    error: "Error",
    interrupted: "Interrumpido"
  };
  var BACKOFF_DELAYS = [1000, 2000, 4000, 8000, 16000, 30000];
  var STALE_CHECK_MS = 5000;
  var els = {
    status: document.getElementById("agmon-status"),
    runBadge: document.getElementById("agmon-runbadge"),
    ref: document.getElementById("agmon-ref"),
    error: document.getElementById("agmon-error"),
    empty: document.getElementById("agmon-empty"),
    run: document.getElementById("agmon-run")
  };
  var state = createRunState();
  var source = null;
  var attempt = 0;
  var retryTimer = null;
  function setStatus(kind) {
    if (!els.status)
      return;
    els.status.dataset.state = kind;
    els.status.textContent = STATUS_LABELS[kind];
  }
  function showError(show) {
    if (els.error)
      els.error.hidden = !show;
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className)
      node.className = className;
    if (text !== undefined)
      node.textContent = text;
    return node;
  }
  function chip(className, text) {
    return el("span", `agmon-chip ${className}`, text);
  }
  function renderRef(config) {
    if (!els.ref || !config)
      return;
    els.ref.textContent = "";
    const caps = config.hardCaps;
    if (caps) {
      els.ref.append(chip("agmon-chip-muted", `Tope: ${caps.maxSteps} pasos · ${caps.budgetLlmCalls} LLM · ${caps.budgetToolCalls} tools · ${caps.latencyS}s · ${(caps.tokens / 1000).toFixed(0)}k tokens`));
    }
    for (const preset of config.presets ?? []) {
      els.ref.append(chip("agmon-chip-muted", `Preset ${preset.label}: ${preset.summary}`));
    }
  }
  function renderRun() {
    if (!els.run || !els.empty || !els.runBadge)
      return;
    const hasActivity = state.eventCount > 0;
    els.empty.hidden = hasActivity;
    els.run.hidden = !hasActivity;
    els.runBadge.hidden = !hasActivity;
    els.run.textContent = "";
    els.runBadge.textContent = "";
    if (!hasActivity)
      return;
    els.runBadge.append(chip(`agmon-chip-${state.status}`, RUN_LABELS[state.status]));
    if (state.runId)
      els.runBadge.append(chip("agmon-chip-muted", `run ${state.runId.slice(0, 8)}`));
    if (state.status === "error" && state.error) {
      const box = el("div", "agmon-banner agmon-banner-error");
      box.append(el("strong", "", "La corrida terminó con error."));
      box.append(el("p", "agmon-pre", state.error));
      els.run.append(box);
    }
    if (state.status === "interrupted") {
      const box = el("div", "agmon-banner agmon-banner-warn");
      box.append(el("strong", "", "Corrida interrumpida."));
      box.append(el("p", "", "Arrancó con RUN_STARTED pero no llegó un evento de cierre dentro del tiempo esperado."));
      els.run.append(box);
    }
    if (state.plan) {
      const details = el("details", "agmon-card");
      details.open = true;
      const summary = el("summary", "agmon-card-title");
      summary.append(el("span", "", `Plan (${state.plan.steps.length} pasos)`));
      if (state.plan.difficultyTier)
        summary.append(chip("agmon-chip-muted", state.plan.difficultyTier));
      details.append(summary);
      const list = el("ol", "agmon-steps");
      for (const step of state.plan.steps) {
        const item = el("li", "", "");
        item.append(el("span", "agmon-step-title", step.title));
        const meta = [];
        if (step.toolHint)
          meta.push(`tool: ${step.toolHint}`);
        if (step.dependsOn.length > 0)
          meta.push(`depende de: ${step.dependsOn.join(", ")}`);
        if (meta.length > 0)
          item.append(el("span", "agmon-muted", meta.join(" · ")));
        list.append(item);
      }
      details.append(list);
      els.run.append(details);
    }
    if (state.toolCalls.length > 0) {
      const card = el("div", "agmon-card");
      card.append(el("div", "agmon-card-title", `Llamadas a tools (${state.toolCalls.length})`));
      for (const tc of state.toolCalls) {
        const row = el("div", "agmon-tool");
        row.append(chip(`agmon-chip-${tc.status === "done" ? "finished" : tc.status === "error" ? "error" : "running"}`, tc.status === "done" ? "ok" : tc.status === "error" ? "falló" : "corriendo"));
        row.append(el("code", "agmon-mono", tc.name));
        if (tc.args)
          row.append(el("pre", "agmon-pre", tc.args));
        if (tc.result)
          row.append(el("pre", "agmon-pre agmon-pre-result", tc.result));
        card.append(row);
      }
      els.run.append(card);
    }
    const feedEntries = [];
    for (const ab of state.abstains) {
      const conf = ab.confidence === null ? "?" : ab.confidence.toFixed(2);
      const thr = ab.threshold === null ? "?" : ab.threshold.toFixed(2);
      feedEntries.push(chip("agmon-chip-error", `Abstención (confianza ${conf} < umbral ${thr}) → ${ab.escalateTo}`));
    }
    for (const rp of state.replans) {
      feedEntries.push(chip("agmon-chip-warn", `Replán intento ${rp.attempt}: ${rp.delta || "(sin detalle)"}`));
    }
    for (const rf of state.reflects) {
      const kappa = rf.cohensKappa === null ? "" : ` · kappa ${rf.cohensKappa.toFixed(2)}`;
      const reasons = rf.reasons.length > 0 ? ` — ${rf.reasons.join("; ")}` : "";
      feedEntries.push(chip("agmon-chip-muted", `Reflexión: ${rf.verdict}${kappa}${reasons}`));
    }
    for (const ho of state.handoffs) {
      feedEntries.push(chip("agmon-chip-muted", `Handoff: ${ho.from || "?"} → ${ho.to || "?"}${ho.reason ? ` (${ho.reason})` : ""}`));
    }
    if (state.team) {
      feedEntries.push(chip("agmon-chip-muted", `Equipo ${state.team.teamId}: ${state.team.members.join(", ") || "sin miembros"}`));
    }
    if (state.synthesis) {
      const n = state.synthesis.selfConsistencyN === null ? "" : ` · consistencia n=${state.synthesis.selfConsistencyN}`;
      const refs = state.synthesis.artifactRefs.length > 0 ? ` · artefactos: ${state.synthesis.artifactRefs.join(", ")}` : "";
      feedEntries.push(chip("agmon-chip-muted", `Síntesis${n}${refs}`));
    }
    if (feedEntries.length > 0) {
      const card = el("div", "agmon-card");
      card.append(el("div", "agmon-card-title", "Eventos del contrato"));
      const feed = el("div", "agmon-feed");
      for (const entry of feedEntries)
        feed.append(entry);
      card.append(feed);
      els.run.append(card);
    }
    if (state.reasoning) {
      const details = el("details", "agmon-card");
      const summary = el("summary", "agmon-card-title", "Razonamiento");
      details.append(summary, el("pre", "agmon-pre", state.reasoning));
      els.run.append(details);
    }
    if (state.text) {
      const card = el("div", "agmon-card");
      card.append(el("div", "agmon-card-title", "Respuesta"));
      card.append(el("p", "agmon-text", state.text));
      els.run.append(card);
    }
  }
  function handlePayload(payload) {
    const event = parseAguiEventLine(payload);
    if (!event)
      return;
    applyAguiEvent(state, event);
    renderRun();
  }
  function connect(streamUrl) {
    setStatus(attempt === 0 ? "connecting" : "reconnecting");
    showError(attempt > 0);
    source = new EventSource(streamUrl);
    source.onopen = () => {
      attempt = 0;
      setStatus("connected");
      showError(false);
    };
    source.onmessage = (ev) => handlePayload(ev.data);
    source.onerror = () => {
      source?.close();
      source = null;
      const delay = BACKOFF_DELAYS[Math.min(attempt, BACKOFF_DELAYS.length - 1)] + Math.floor(Math.random() * 300);
      attempt += 1;
      setStatus("error");
      showError(true);
      retryTimer = setTimeout(() => connect(streamUrl), delay);
    };
  }
  async function boot() {
    if (!els.status || !els.run)
      return;
    try {
      const res = await fetch("/admin/agentic/monitor/config", { headers: { accept: "application/json" } });
      if (!res.ok) {
        setStatus("disabled");
        if (els.empty) {
          els.empty.hidden = false;
          els.empty.querySelector("p").textContent = "El monitor AG-UI está apagado (flag agui_live_monitor sin activar). No se abre ninguna conexión hasta que se active de forma explícita.";
        }
        return;
      }
      const config = await res.json();
      if (config.enabled !== true || typeof config.streamUrl !== "string") {
        setStatus("disabled");
        return;
      }
      renderRef(config);
      connect(config.streamUrl);
      setInterval(() => {
        if (markRunInterruptedIfStale(state))
          renderRun();
      }, STALE_CHECK_MS);
    } catch {
      setStatus("error");
      showError(true);
    }
  }
  function injectCss() {
    const style = document.createElement("style");
    style.textContent = `
    #agmon-status[data-state="connecting"], #agmon-status[data-state="reconnecting"] { color: var(--warning); }
    #agmon-status[data-state="connected"] { color: var(--success-text); }
    #agmon-status[data-state="error"] { color: var(--danger-text); }
    #agmon-status[data-state="disabled"] { color: var(--muted); }
    .agmon-chip { display:inline-flex; align-items:center; gap:4px; padding:2px var(--space-2); border-radius:var(--radius-chip); font-size:0.78rem; font-weight:600; border:1px solid var(--border); background:var(--bg2); color:var(--muted); }
    .agmon-chip-running { color:var(--brand-primary); border-color:var(--brand-primary); }
    .agmon-chip-finished { color:var(--success-text); border-color:var(--success); background:var(--success-bg); }
    .agmon-chip-error { color:var(--danger-text); border-color:var(--danger); background:var(--danger-bg); }
    .agmon-chip-warn { color:var(--warning); }
    .agmon-card { background:var(--card); border:1px solid var(--border); border-radius:var(--radius-card); box-shadow:var(--shadow-card); padding:var(--space-4); margin-bottom:var(--space-4); }
    .agmon-card-title { font-family:var(--font-heading); font-weight:700; margin-bottom:var(--space-3); display:flex; gap:var(--space-2); align-items:center; flex-wrap:wrap; }
    .agmon-steps { margin:0; padding-left:var(--space-6); display:grid; gap:var(--space-2); }
    .agmon-step-title { display:block; font-weight:600; }
    .agmon-muted { color:var(--muted); font-size:0.82rem; }
    .agmon-tool { display:grid; gap:var(--space-2); padding:var(--space-2) 0; border-top:1px solid var(--border); }
    .agmon-tool:first-of-type { border-top:0; }
    .agmon-mono { font-family:var(--font-mono); font-size:0.85rem; color:var(--text); }
    .agmon-pre { margin:0; font-family:var(--font-mono); font-size:0.8rem; color:var(--muted); background:var(--bg2); border-radius:var(--radius-btn); padding:var(--space-2) var(--space-3); white-space:pre-wrap; word-break:break-word; max-height:180px; overflow:auto; }
    .agmon-pre-result { color:var(--success-text); }
    .agmon-feed { display:flex; flex-wrap:wrap; gap:var(--space-2); }
    .agmon-text { white-space:pre-wrap; line-height:1.6; margin:0; }
    .agmon-banner { border-radius:var(--radius-card); padding:var(--space-4); margin-bottom:var(--space-4); display:grid; gap:var(--space-2); }
    .agmon-banner-error { background:var(--danger-bg); color:var(--danger-text); }
    .agmon-banner-warn { background:var(--warning); color:var(--on-accent); opacity:0.92; }
  `;
    document.head.append(style);
  }
  if (typeof document !== "undefined") {
    injectCss();
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => void boot());
    } else {
      boot();
    }
  }
})();
