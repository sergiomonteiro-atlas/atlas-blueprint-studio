/* app.js — orquestrador da SPA: boot, estado, eventos, atalhos, drawers e câmara. */

import { state, loadBundle, loadSOP, allScenarios, getScenario, mobilize,
         divisionsById, agentsBySlug, mdToHtml } from './store.js';
import { initCanvas, layout, setScenarioActivity, resetCamera, focusDivision,
         pulseDivision, icon } from './canvas.js';
import { renderMetrics, runScenario, stopRun, buildQueue, termLine } from './simulator.js';
import { initChatBuilder } from './chat-builder.js';

const $ = (id) => document.getElementById(id);

/* ---------- boot ---------- */
async function boot() {
  try {
    await loadBundle();
  } catch (e) {
    $('boot').innerHTML = `<div class="b" style="color:#FCA5A5;font-family:JetBrains Mono,monospace;font-size:12px">
      Falhou o carregamento de public/data/atlas-bundle.json<br>(${e.message})<br><br>
      Arranca o servidor na raiz do estúdio:<br><b>python -m http.server 8080</b></div>`;
    return;
  }

  initCanvas();
  layout(state.aspect);
  renderScenarioSelect();
  initChatBuilder({ onScenarioCreated: onScenarioCreated });
  wireUI();
  wireKeys();

  selectScenario(allScenarios()[0]?.id, { animate: true });

  $('boot').classList.add('hide');
  startTubes();                    // WebGL decorativo, lazy (não bloqueia o primeiro paint)
}

function startTubes() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setTimeout(() => {
    import('./vendor/tubes-loader.js')
      .then(m => m.startTubes(document.getElementById('tubesCanvas')))
      .catch(() => { /* WebGL indisponível: o fundo de pontos mantém-se */ });
  }, 900);
}

/* ---------- seletor de cenários ---------- */
function renderScenarioSelect() {
  const sel = $('scenarioSelect');
  const scenarios = allScenarios();
  const customs = scenarios.filter(s => s.source === 'custom');
  const initiatives = scenarios.filter(s => s.source === 'initiative');
  const issues = scenarios.filter(s => s.source === 'issue');
  const opt = (s) => {
    const iconI = s.source === 'initiative' ? '◆' : s.source === 'custom' ? '✦' : '#';
    const num = s.source === 'issue' ? ` #${s.number}` : '';
    return `<option value="${s.id}">${iconI} ${s.id}${num} · ${s.title.slice(0, 64)}</option>`;
  };
  sel.innerHTML =
    (customs.length ? `<optgroup label="Blueprints (Chat)">${customs.map(opt).join('')}</optgroup>` : '') +
    `<optgroup label="Iniciativas Ativas">${initiatives.map(opt).join('')}</optgroup>` +
    `<optgroup label="Discoveries (Issues)">${issues.map(opt).join('')}</optgroup>`;
  sel.addEventListener('change', () => selectScenario(sel.value, { animate: true }));
}

function onScenarioCreated(id) {
  renderScenarioSelect();
  selectScenario(id, { animate: true });
}

/* ---------- seleção de cenário ---------- */
function selectScenario(id, { animate = false } = {}) {
  const scenario = getScenario(id);
  if (!scenario) return;
  state.scenario = scenario;
  $('scenarioSelect').value = id;

  state.mobilization = mobilize(scenario);
  setScenarioActivity(scenario, state.mobilization);
  renderMetrics();
  buildQueue(scenario);

  resetCamera();
  runScenario(scenario, state.mobilization);

  if (animate) pulseDivision(state.mobilization.divisions[0]);
}

/* ---------- topo: maturidade + gravação ---------- */
function wireUI() {
  for (const btn of $('modeSeg').querySelectorAll('button')) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  }
  $('btnAspect').addEventListener('click', toggleAspect);
  $('btnPres').addEventListener('click', () => setPresentation(!state.presentation));
  $('btnReset').addEventListener('click', () => { resetCamera(); toast('câmara reset'); });
  $('adClose').addEventListener('click', closeAgentDrawer);

  // ícones estáticos dos botões
  for (const holder of document.querySelectorAll('[data-icon]')) {
    holder.outerHTML = icon(holder.dataset.icon, holder.className);
  }
  setAspectIcon();
}

function setMode(mode) {
  state.mode = mode;
  document.body.dataset.mode = mode;
  for (const btn of $('modeSeg').querySelectorAll('button')) {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  }
  renderMetrics();
  termLine('SYS', `maturidade → ${mode.toUpperCase()} · feixes a ${mode === 'native' ? '1.2s (ciano/dourado, fluxo paralelo)' : mode === 'first' ? '2.8s (âmbar, handoffs manuais)' : '5s (vermelho, gargalos nos conectores)'}`);
  if (state.scenario && state.mobilization) runScenario(state.scenario, state.mobilization);
}

const ASPECT_ICONS = {
  '16:9': 'rectangle-horizontal',
  '9:16': 'rectangle-vertical',
};

function setAspectIcon() {
  const holder = $('aspectIcon');
  const name = ASPECT_ICONS[state.aspect];
  holder.innerHTML = (icon(name, '').match(/<svg[^>]*>(.*)<\/svg>/) || ['', ''])[1];
}

function toggleAspect() {
  state.aspect = state.aspect === '16:9' ? '9:16' : '16:9';
  document.body.dataset.aspect = state.aspect;
  $('aspectLabel').textContent = state.aspect;
  setAspectIcon();
  layout(state.aspect);
  if (state.scenario && state.mobilization) setScenarioActivity(state.scenario, state.mobilization);
  toast('enquadramento ' + state.aspect);
}

function setPresentation(on) {
  state.presentation = on;
  document.body.classList.toggle('presentation', on);
  if (on) toast('modo apresentação — P para sair');
}

/* ---------- teclado ---------- */
function wireKeys() {
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select')) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    switch (e.key.toLowerCase()) {
      case 'p': setPresentation(!state.presentation); break;
      case 'r': resetCamera(); closeAgentDrawer(); toast('câmara reset'); break;
      case 'a': toggleAspect(); break;
      case 'm': {
        const order = ['traditional', 'first', 'native'];
        setMode(order[(order.indexOf(state.mode) + 1) % 3]);
        break;
      }
      case 'escape': closeAgentDrawer(); $('chatDrawer').classList.remove('open'); break;
      case '1': setMode('traditional'); break;
      case '2': setMode('first'); break;
      case '3': setMode('native'); break;
    }
  });
}

/* ---------- drawers: divisão / agente / dossiê ---------- */
async function openDivisionDrawer(divId) {
  const d = divisionsById()[divId];
  const mob = state.mobilization;
  const agents = mob?.agentsByDivision[divId] || [];
  const scenario = state.scenario;
  $('adKicker').textContent = `DEPARTAMENTO · ${d.id.toUpperCase()} · CENÁRIO ${scenario.id}`;
  $('adTitle').textContent = d.label;
  const sop = await safeSOP();

  const agentBlocks = agents.map(a => {
    const x = sop?.[a.slug];
    return `
      <div class="dsec">
        <div class="dsec-t">${a.emoji || '•'} ${a.name} ${a.runbooks?.length ? `<span class="mono" style="font-size:8.5px;color:var(--gov)">runbook: ${a.runbooks.join(', ')}</span>` : ''}</div>
        <div style="font-size:11.5px;color:var(--ink-dim);line-height:1.55">${a.description}</div>
        ${x ? `
          <div style="margin-top:8px; display:flex; gap:6px; flex-wrap:wrap">
            <button class="btn" data-sop="${a.slug}" data-tab="sop">${icon('file-text')} SOP COMPLETO</button>
            <button class="btn" data-sop="${a.slug}" data-tab="soul">${icon('sparkles')} SOUL.md</button>
          </div>
          <div id="sopView-${a.slug}" style="margin-top:9px"></div>` : ''}
        ${a.tools?.length ? `<div class="mono" style="margin-top:6px;font-size:9.5px;color:var(--ink-faint)">tools: ${a.tools.join(' · ')}</div>` : ''}
        <div class="mono" style="margin-top:5px;font-size:9px;color:var(--ink-faint)">Atlas-Agents-OS · ${a.path}</div>
      </div>`;
  }).join('');

  const locks = (scenario.humanLocks || []).map(l => `
    <div class="lock-item">
      <span class="lvl ${l.level}">${l.level}</span>
      <div><div class="q">${l.quote}</div><div class="k" style="margin-top:3px">${l.kind}</div></div>
    </div>`).join('') || '<div class="chat-hint">sem travas humanas registadas neste cenário.</div>';

  const steps = (scenario.steps || []).map((s, i) => `
    <div class="step-row">
      <span class="n">${i + 1}</span>
      <div><div class="l">${s.label}</div><div class="d">${s.detail || ''}</div></div>
    </div>`).join('');

  const dossierHTML = scenario.dossier || scenario.body
    ? `<div class="dsec"><div class="dsec-t">${scenario.dossier ? 'DOSSIÊ DA INICIATIVA' : 'CORPO DA ISSUE'} · ${scenario.repoPath || ('issue #' + scenario.number)}</div>
       <div class="md" id="dossierMd" style="max-height:420px;overflow-y:auto">${mdToHtml((scenario.dossier || scenario.body).slice(0, 9000))}</div></div>`
    : '';

  $('adBody').innerHTML = `
    <div class="dsec">
      <div style="display:flex;align-items:center;gap:9px;margin-bottom:8px">
        <span class="picon" style="--div-color:${d.color};width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:${d.color}22;border:1px solid ${d.color}55">${icon(iconName(d.icon))}</span>
        <div>
          <div class="mono" style="font-size:9.5px;color:var(--ink-faint)">${d.agentCount} agentes no catálogo · ${agents.length} mobilizados neste cenário</div>
        </div>
      </div>
      ${scenario.thesis ? `<div style="font-size:11.5px;line-height:1.55;color:var(--ink-dim)"><b style="color:var(--ink)">Tese:</b> ${scenario.thesis}</div>` : ''}
      ${scenario.nextAction ? `<div style="font-size:11.5px;line-height:1.55;color:var(--ink-dim);margin-top:6px"><b style="color:var(--ink)">Next action:</b> ${scenario.nextAction}</div>` : ''}
    </div>
    <div class="dsec"><div class="dsec-t">PLANO DE EXECUÇÃO</div>${steps}</div>
    <div class="dsec"><div class="dsec-t">TRAVAS HUMANAS (A2/A3)</div>${locks}</div>
    ${agentBlocks || '<div class="chat-hint">nenhum agente mobilizado desta divisão.</div>'}
    ${dossierHTML}
  `;

  for (const btn of $('adBody').querySelectorAll('[data-sop]')) {
    btn.addEventListener('click', () => showSOP(btn.dataset.sop, btn.dataset.tab));
  }

  $('agentDrawer').classList.add('open');
}

function iconName(pascal) { return pascal.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

async function showSOP(slug, tab) {
  const sop = await safeSOP();
  const a = agentsBySlug()[slug];
  const holder = document.getElementById('sopView-' + slug);
  if (!sop?.[slug] || !holder || !a) return;
  const x = sop[slug];
  const content = tab === 'soul'
    ? `<div class="soul-box">
         <div class="dsec-t">SOUL.md · identidade e limites (derivado de ${x.path})</div>
         <div class="md"><h3>${x.identity.replace(/^#\s*/, '')}</h3>${mdToHtml(x.soul || '(sem secções de identidade neste agente)')}</div>
       </div>`
    : `<div class="dsec-t">SOP · ${a.name} (AGENTS.md derivado de ${x.path})</div>
       <div class="md" style="max-height:430px;overflow-y:auto">${mdToHtml(x.sop || '(vazio)')}</div>`;
  holder.innerHTML = content;
  holder.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

let sopWarned = false;
async function safeSOP() {
  try { return await loadSOP(); }
  catch (e) {
    if (!sopWarned) { sopWarned = true; toast('atlas-sop.json indisponível: ' + e.message); }
    return null;
  }
}

function openAgentDrawer(slug) {
  const a = agentsBySlug()[slug];
  if (!a) return;
  openDivisionDrawer(a.division).then(() => {
    // após abrir a divisão, salta para o bloco do agente e mostra o SOP
    setTimeout(() => showSOP(slug, 'sop'), 80);
    document.querySelector(`#adBody [data-sop="${slug}"][data-tab="sop"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function closeAgentDrawer() { $('agentDrawer').classList.remove('open'); }

/* expondo handlers para canvas.js (evita import circular) */
window.__openDivision = (id) => openDivisionDrawer(id);
window.__openAgent = (slug) => openAgentDrawer(slug);

/* ---------- toast ---------- */
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

boot();
