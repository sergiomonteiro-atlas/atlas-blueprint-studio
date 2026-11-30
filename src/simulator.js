/* simulator.js — simulação de execução: métricas por maturidade, terminal de logs
   passo a passo e fila PARA APROVAR (trava humana A2/A3) com pulsos no mapa. */

import { state, metricsFor, lockTitle, nowStamp } from './store.js';
import { pulseDivision, flashAllLinks, icon } from './canvas.js';

let queueCards = [];

/* ---------- métricas ---------- */
export function renderMetrics() {
  const m = metricsFor(state.scenario, state.mode);
  const unit = state.mode === 'traditional' ? 'manual' : state.mode === 'first' ? 'híbrido' : 'agêntico';
  document.getElementById('mCycle').innerHTML = m.cycle;
  document.getElementById('mCost').innerHTML = m.cost + ` <small>${unit}</small>`;
  document.getElementById('mAuto').textContent = m.autonomy;
}

/* ---------- terminal ---------- */
const SPEED = {
  traditional: { line: 640, step: 1300, gate: 2600, jitter: 220 },
  first: { line: 240, step: 640, gate: 1100, jitter: 120 },
  native: { line: 85, step: 240, gate: 520, jitter: 40 },
};

let player = { timer: null, runId: 0 };

export function stopRun() {
  if (player.timer) { clearTimeout(player.timer); player.timer = null; }
  player.runId++;
  setTermState('idle', 'IDLE');
}

function termEl() { return document.getElementById('termBody'); }

function setTermState(cls, txt) {
  const s = document.getElementById('termState');
  s.className = 'state ' + cls;
  document.getElementById('termStateText').textContent = txt;
}

export function termLine(tag, msg, { hi = false, cls = '' } = {}) {
  const body = termEl();
  const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 30;
  const ln = document.createElement('div');
  ln.className = 'ln' + (hi ? ' hi' : '') + (cls ? ' ' + cls : '');
  const tagCls = { ORCH: 'tag-ORCH', CORTEX: 'tag-CORTEX', GATE: 'tag-GATE', HUMAN: 'tag-HUMAN', SYS: 'tag-SYS', ERR: 'tag-ERR' }[tag] || 'tag-SYS';
  ln.innerHTML = `<span class="ts">${nowStamp()}</span><span class="tag ${tagCls}">[${tag.padEnd(6)}]</span><span class="msg"></span>`;
  ln.querySelector('.msg').textContent = msg;
  body.appendChild(ln);
  while (body.children.length > 400) body.firstChild.remove();
  if (atEnd) body.scrollTop = body.scrollHeight;
}

const sleep = (ms) => new Promise(res => { player.timer = setTimeout(res, ms); });

/* construção do guião de execução do cenário */
function buildScript(scenario, mob) {
  const mem = state.bundle.memory;
  const lines = [];
  lines.push({ tag: 'SYS', msg: `boot atlas-agents-os · hermes router + ruflo swarm · modo=${state.mode.toUpperCase()}` });
  lines.push({ tag: 'CORTEX', msg: `memória: ${mem.rules.length} regras carregadas (${mem.cortex.stores.join(' · ')}) · contexto=${scenario.id}` });
  for (const r of (state.bundle.memory.rules || []).slice(0, 2)) {
    lines.push({ tag: 'CORTEX', msg: `  ${r.id} [${r.section}] ${r.text.slice(0, 110)}…` });
  }
  lines.push({ tag: 'ORCH', msg: `mobilização: ${mob.divisions.length} divisões · ${mob.agentCount} agentes · runbooks=${mob.matchedRunbooks.map(r => r.slug).join(',') || '—'}` });
  for (const dId of mob.divisions) {
    const agents = mob.agentsByDivision[dId] || [];
    const d = state.bundle.divisions.find(x => x.id === dId);
    lines.push({ tag: 'ORCH', msg: `  ↔ ${d.label.padEnd(22)} ${agents.map(a => a.emoji + ' ' + a.name).slice(0, 3).join(', ')}${agents.length > 3 ? ` +${agents.length - 3}` : ''}` });
  }
  lines.push({ tag: 'SYS', msg: `plano: ${(scenario.steps || []).length} passos · ${(scenario.humanLocks || []).length} travas humanas registadas` });
  return lines;
}

/* player assíncrono — respeita a velocidade do modo e as travas */
export async function runScenario(scenario, mob) {
  stopRun();
  const runId = player.runId;
  const S = SPEED[state.mode] || SPEED.native;
  const body = termEl();
  body.innerHTML = '';
  document.getElementById('termScenario').textContent = `${scenario.id} · ${scenario.title.slice(0, 46)}`;
  setTermState('running', 'A EXECUTAR');

  const wait = async (ms) => {
    await sleep(ms);
    if (player.runId !== runId) throw 'cancelled';
  };

  try {
    for (const l of buildScript(scenario, mob)) {
      termLine(l.tag, l.msg, { hi: l.tag === 'ORCH' });
      await wait(S.line + Math.random() * S.jitter);
    }

    const steps = scenario.steps || [];
    const locks = queueCards;                 // cópias com _at (agenda) e _resolved (estado vivo)
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      termLine('ORCH', `passo ${i + 1}/${steps.length} ▸ ${st.detail || st.label}`, { hi: true });
      await wait(S.step);
      // travas humanas agendadas para este intervalo de passos
      const gatesForStep = locks.filter(l => !l._resolved && Math.min(steps.length - 1, l._at ?? 0) === i);
      for (const g of gatesForStep) {
        termLine('GATE', `trava humana ${g.level} · ${lockTitle(g.kind)} — "${g.quote.slice(0, 120)}"`, { cls: 'ln-gate', hi: true });
        setTermState('waiting', `AGUARDA ${g.level}`);
        markGateActive(g);
        await wait(S.gate * (state.mode === 'traditional' ? 2.2 : 1));
        if (player.runId !== runId) throw 'cancelled';
        if (g._resolved === 'approved') {
          termLine('HUMAN', `aprovado pelo fundador ▸ ${lockTitle(g.kind)} — retomar`, { cls: 'ln-ok' });
        } else if (g._resolved === 'adjusted') {
          termLine('HUMAN', `ajuste pedido ▸ ${lockTitle(g.kind)} — reexecutar segmento`, { cls: 'ln-gate' });
        } else {
          termLine('HUMAN', state.mode === 'traditional'
            ? `handoff manual concluído (simulado) ▸ ${lockTitle(g.kind)}`
            : `gate ${g.level} limpo por política de simulação ▸ ${lockTitle(g.kind)}`, { cls: 'ln-ok' });
        }
        setTermState('running', 'A EXECUTAR');
      }
      if (i === Math.floor(steps.length / 2)) {
        termLine('CORTEX', 'checkpoint de memória: passos intermediários persistidos no gbrain (simulado)');
        await wait(S.line);
      }
    }

    termLine('ORCH', `execução concluída · ${(steps.length)} passos · ${(locks.length)} gates humanos`, { cls: 'ln-ok', hi: true });
    termLine('HUMAN', `entregável: blueprint ${scenario.id} — fila de decisão do sponsor em AtlasHQ (simulação)`, { cls: 'ln-ok' });
    setTermState('idle', 'CONCLUÍDO');
    flashAllLinks();
  } catch (e) {
    if (e !== 'cancelled') {
      termLine('ERR', 'falha na simulação: ' + (e && e.message || e));
      setTermState('idle', 'ERRO');
    }
  }
}

/* ---------- fila PARA APROVAR ---------- */
let queueCards = [];

export function buildQueue(scenario) {
  const locks = (scenario.humanLocks || []).map(l => ({ ...l, _resolved: null, _at: null }));
  // distribuir gates ao longo dos passos (gate i entra no passo proporcional)
  const n = Math.max(1, (scenario.steps || []).length);
  locks.forEach((l, i) => { l._at = Math.min(n - 1, Math.round(((i + 1) / (locks.length + 1)) * n)); });
  if (!locks.length) {
    locks.push({
      kind: 'review_gate', level: 'A2', _resolved: null,
      _at: Math.max(0, n - 1),
      quote: 'Revisão humana do entregável antes de qualquer uso externo (política de governança Atlas).',
    });
  }
  queueCards = locks;
  renderQueue();
}

function renderQueue() {
  const list = document.getElementById('queueList');
  document.getElementById('queueCount').innerHTML =
    `<b>${queueCards.filter(c => c._resolved === 'approved').length}</b> aprovadas · ${queueCards.length} total`;
  if (!queueCards.length) {
    list.innerHTML = `<div class="queue-empty">fila vazia — sem travas humanas neste cenário</div>`;
    return;
  }
  list.innerHTML = '';
  for (const c of queueCards) {
    const st = c._resolved === 'approved' ? 'APROVADO ✓'
      : c._resolved === 'adjusted' ? 'AJUSTE PEDIDO'
      : 'PENDENTE';
    const div = document.createElement('div');
    div.className = 'qcard' + (c._resolved === 'approved' ? ' approved done' : c._resolved === 'adjusted' ? ' adjusted' : '');
    div.dataset.kind = c.kind;
    div.innerHTML = `
      <div class="qtop">
        <span class="lvl ${c.level}">${c.level}</span>
        <span class="kind">${lockTitle(c.kind)}</span>
        <span class="st">${st}</span>
      </div>
      <div class="quote">${c.quote}</div>
      ${c._resolved ? '' : `<div class="acts">
        <button class="btn adjust">${icon('undo-2')} PEDIR AJUSTE</button>
        <button class="btn approve">${icon('badge-check')} APROVAR</button>
      </div>`}`;
    div.querySelector('.adjust')?.addEventListener('click', () => resolveCard(c, 'adjusted'));
    div.querySelector('.approve')?.addEventListener('click', () => resolveCard(c, 'approved'));
    list.appendChild(div);
  }
}

function markGateActive(g) {
  const list = document.getElementById('queueList');
  list.querySelectorAll('.qcard').forEach(el => el.style.outline = '');
  const el = list.querySelector(`.qcard[data-kind="${g.kind}"]`);
  if (el && !g._resolved) el.style.outline = '1px solid rgba(249,115,22,.7)';
}

export function resolveCard(card, resolution) {
  card._resolved = resolution;
  renderQueue();
  // pulso verde no mapa: no pilar mais relacionado ao tipo de trava
  const target = divisionForLock(card.kind);
  pulseDivision(target);
  if (resolution === 'approved') {
    termLine('HUMAN', `APROVADO ▸ ${lockTitle(card.kind)} [${card.level}] — pulso no pilar "${target}"`);
    const remaining = queueCards.filter(c => !c._resolved).length;
    if (remaining === 0) {
      termLine('HUMAN', 'todos os gates A2/A3 limpos — mandato de execução emitido ao orquestrador (simulação)', { cls: 'ln-ok', hi: true });
      setTermState('idle', 'MANDATO OK');
      flashAllLinks();
    } else {
      setTermState('waiting', `AGUARDA ${remaining} GATE${remaining > 1 ? 'S' : ''}`);
    }
  } else {
    termLine('HUMAN', `AJUSTE PEDIDO ▸ ${lockTitle(card.kind)} [${card.level}] — o orquestrador re-trabalha o segmento`);
    setTermState('waiting', 'AJUSTE EM CURSO');
    // limpar o ajuste passado uns segundos (simulação de re-trabalho)
    setTimeout(() => {
      if (card._resolved === 'adjusted') {
        card._resolved = null;
        renderQueue();
        setTermState('running', 'A EXECUTAR');
        termLine('ORCH', `re-trabalho concluído ▸ ${lockTitle(card.kind)} de volta para a fila`);
      }
    }, 4200);
  }
}

const LOCK_DIV = {
  signature_submission: 'sales',
  legal_financial: 'finance',
  venture_mandate: 'project-management',
  autonomy_boundary: 'specialized',
  publish_contact: 'marketing',
  routines: 'engineering',
  account_access: 'security',
  deploy_install: 'engineering',
  review_gate: 'project-management',
};

function divisionForLock(kind) {
  const mob = state.mobilization;
  if (mob && mob.divisions.includes(LOCK_DIV[kind])) return LOCK_DIV[kind];
  return mob ? mob.divisions[0] : 'specialized';
}
