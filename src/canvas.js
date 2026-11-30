/* canvas.js — mapa operacional: memória, orquestrador, grelha 4×2, feixes Bézier,
   pan & zoom cinematográfico, pulsos de aprovação e layouts 16:9 / 9:16. */

import { ICONS } from './icons.js';
import { state, divisionsById, shortName } from './store.js';

export function icon(name, cls = '') {
  const inner = ICONS[name] || ICONS['circle-alert'] || '';
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

/* layouts lógicos fixos (o stage é escalado para caber no viewport) */
const LAYOUTS = {
  '16:9': {
    w: 1600, h: 900,
    founder: { x: 118, y: 56, w: 250 },
    cortex: { x: 452, y: 46, w: 320 },
    rules: { x: 1078, y: 42, w: 470 },
    orch: { x: 590, y: 252, w: 400 },
    grid: { x0: 116, y0: 452, cw: 330, ch: 150, gx: 24, gy: 26, cols: 4 },
  },
  '9:16': {
    w: 640, h: 1180,
    founder: { x: 30, y: 34, w: 280 },
    cortex: { x: 340, y: 34, w: 270 },
    orch: { x: 120, y: 196, w: 400 },
    grid: { x0: 12, y0: 396, cw: 300, ch: 122, gx: 16, gy: 18, cols: 2 },
  },
};

const NS = 'http://www.w3.org/2000/svg';

let viewport, stage, net, linksG, sparksG;
let nodeEls = {};          // key -> element
let currentLayout = null;
let view = { scale: 1, x: 0, y: 0, user: { x: 0, y: 0, k: 1 } };

export function initCanvas() {
  viewport = document.getElementById('viewport');
  stage = document.getElementById('stage');
  net = document.getElementById('net');
  linksG = document.getElementById('links');
  sparksG = document.getElementById('sparks');

  buildNodes();
  // as ligações são (re)geradas por layout(), depois de posicionar os nós

  viewport.addEventListener('wheel', onWheel, { passive: false });
  viewport.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('resize', () => fitView(true));
}

/* ---------------- construção dos nós ---------------- */
function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function buildNodes() {
  nodeEls = {};

  const founder = el(`
    <div class="node node-hub node-founder" data-node="founder">
      <div class="card">
        <div class="hub-name">FUNDADOR <span style="color:#D4AF37">(SM)</span></div>
        <div class="hub-sub">SPONSOR · DECISÕES RESERVADAS & BUDGET</div>
        <div style="margin-top:7px">
          <span class="hub-chip">${icon('user-check')} tese · MVP · handoff</span>
          <span class="hub-chip">${icon('hand')} A2/A3 na fila</span>
        </div>
      </div>
    </div>`);
  stage.appendChild(founder);
  nodeEls.founder = founder;

  const cortex = el(`
    <div class="node node-hub node-cortex" data-node="cortex">
      <div class="card">
        <div class="hub-name" style="color:#67E8F9">ATLAS-CORTEX</div>
        <div class="hub-sub">GBRAIN · OBSIDIAN · SUPABASE PGVECTOR</div>
        <div style="margin-top:7px" id="cortexChips"></div>
      </div>
    </div>`);
  stage.appendChild(cortex);
  nodeEls.cortex = cortex;

  const rules = el(`
    <div class="node node-rules" data-node="rules">
      <div class="card">
        <div class="rules-head"><span class="live"></span> REGRAS DE CONTEXTO ATIVAS · ATLAS-CORTEX</div>
        <div id="rulesList"></div>
      </div>
    </div>`);
  stage.appendChild(rules);
  nodeEls.rules = rules;

  const orch = el(`
    <div class="node node-hub node-orch" data-node="orch">
      <div class="card">
        <div class="hub-name">ATLAS-AGENTS-OS</div>
        <div class="hub-sub">HERMES + RUFLO SWARM · ORQUESTRADOR CENTRAL</div>
        <div style="margin-top:7px" id="orchChips"></div>
      </div>
    </div>`);
  stage.appendChild(orch);
  nodeEls.orch = orch;

  const gridWrap = el(`<div data-node="grid" style="position:absolute;left:0;top:0"></div>`);
  stage.appendChild(gridWrap);
  nodeEls.grid = gridWrap;
  for (const d of state.bundle.divisions) {
    const card = el(`
      <div class="node pillar" data-division="${d.id}" style="--div-color:${d.color}">
        <div class="card">
          <div class="pillar-head">
            <span class="picon">${icon(iconNameFor(d.icon))}</span>
            <div>
              <div class="pillar-title">${d.label}</div>
              <div class="pillar-sub tnum">${d.agentCount} agentes no catálogo</div>
            </div>
          </div>
          <div class="pillar-agents" data-agents></div>
          <div class="pillar-tools" data-tools></div>
        </div>
      </div>`);
    card.addEventListener('click', (ev) => {
      if (ev.target.closest('.agent-chip')) return;   // chip tem handler próprio
      focusDivision(d.id, { openDrawer: true });
    });
    gridWrap.appendChild(card);
    nodeEls['div:' + d.id] = card;
  }
}

function iconNameFor(lucide) {
  // divisions.json usa PascalCase ("GraduationCap"); icons.js usa kebab-case
  return lucide.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

/* ---------------- posicionamento ---------------- */
export function layout(aspect = state.aspect) {
  const L = LAYOUTS[aspect] || LAYOUTS['16:9'];
  currentLayout = L;
  net.setAttribute('viewBox', `0 0 ${L.w} ${L.h}`);
  stage.style.width = L.w + 'px';
  stage.style.height = L.h + 'px';

  const place = (key, box, h) => {
    const n = nodeEls[key];
    if (!n) return;
    n.style.left = box.x + 'px';
    n.style.top = box.y + 'px';
    n.style.width = box.w + 'px';
    if (h) n.style.height = h + 'px';
  };
  place('founder', L.founder);
  place('cortex', L.cortex);
  if (L.rules) place('rules', L.rules);
  nodeEls.rules.style.display = L.rules ? '' : 'none';
  place('orch', L.orch);

  const g = L.grid;
  let i = 0;
  for (const d of state.bundle.divisions) {
    const card = nodeEls['div:' + d.id];
    const col = i % g.cols, row = Math.floor(i / g.cols);
    card.style.left = (g.x0 + col * (g.cw + g.gx)) + 'px';
    card.style.top = (g.y0 + row * (g.ch + g.gy)) + 'px';
    card.style.width = g.cw + 'px';
    i++;
  }

  renderLinks();
  fitView(true);
}

/* ---------------- ligações Bézier + feixes ---------------- */
function center(key) {
  const n = nodeEls[key.startsWith('div:') ? key : key];
  if (!n) return { x: 0, y: 0 };
  const L = currentLayout;
  if (key === 'founder' || key === 'cortex' || key === 'orch' || key === 'rules') {
    const w = parseFloat(n.style.width) || 300;
    const h = n.offsetHeight || 120;
    return { x: parseFloat(n.style.left) + w / 2, y: parseFloat(n.style.top) + h / 2 };
  }
  // pilares: usar o layout da grelha (offsetHeight não fiável durante transição)
  const g = L.grid;
  const idx = state.bundle.divisions.findIndex(d => 'div:' + d.id === key);
  const col = idx % g.cols, row = Math.floor(idx / g.cols);
  return {
    x: g.x0 + col * (g.cw + g.gx) + g.cw / 2,
    y: g.y0 + row * (g.ch + g.gy) + g.ch / 2,
  };
}

function bezier(p1, p2, bend = 0.35) {
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const cx = mx - dy * bend, cy = my + dx * bend;
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

function bezierPoint(p1, p2, bend = 0.35, t = 0.5) {
  const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const cx = mx - dy * bend, cy = my + dx * bend;
  const u = 1 - t;
  return {
    x: u * u * p1.x + 2 * u * t * cx + t * t * p2.x,
    y: u * u * p1.y + 2 * u * t * cy + t * t * p2.y,
  };
}

function edgeAnchor(fromKey, toKey) {
  // liga bordas em vez de centros, para os feixes não atravessarem as cards
  const a = { ...center(fromKey) }, b = { ...center(toKey) };
  const L = currentLayout;
  if (L.w < 800) {
    // layout vertical: entra/sai por baixo/cima
    if (fromKey === 'orch') { a.y += 60; b.y -= 62; }
    else if (toKey === 'orch') { a.y += 58; b.y -= 60; }
    else if (fromKey === 'cortex') { a.y += 50; b.y -= 58; }
  } else {
    if (fromKey === 'orch' && toKey.startsWith('div:')) { a.y += 54; b.y -= 78; }
    else if (toKey === 'orch' && fromKey.startsWith('div:')) { a.y += 54; b.y -= 78; }
    else if (fromKey === 'cortex' && toKey === 'orch') { a.y += 44; b.y -= 58; }
  }
  return [a, b];
}

function makeLink(id, dAttr, opts = {}) {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', 'link');
  g.dataset.link = id;
  const base = document.createElementNS(NS, 'path');
  base.setAttribute('d', dAttr);
  base.setAttribute('class', 'base');
  g.appendChild(base);
  const beam = document.createElementNS(NS, 'path');
  beam.setAttribute('d', dAttr);
  beam.setAttribute('class', 'beam' + (opts.rev ? ' rev' : '') + (opts.gov ? ' gov' : ''));
  g.appendChild(beam);
  if (opts.flash !== false) {
    const flash = document.createElementNS(NS, 'path');
    flash.setAttribute('d', dAttr);
    flash.setAttribute('class', 'flash');
    g.appendChild(flash);
  }
  linksG.appendChild(g);
  return g;
}

function renderLinks() {
  if (!currentLayout) return;
  linksG.innerHTML = '';
  sparksG.innerHTML = '';

  const L = currentLayout;
  const founderC = center('founder'), cortexC = center('cortex'), orchC = center('orch');

  // FUNDADOR ↔ ATLAS-CORTEX (bidirecional)
  const f1 = { x: founderC.x + 60, y: L.rules && L.w > 800 ? founderC.y : founderC.y - 40 };
  const c1 = { x: cortexC.x - 60, y: f1.y };
  const f2 = { x: founderC.x + 60, y: founderC.y + 34 };
  const c2 = { x: cortexC.x - 60, y: founderC.y + 34 };
  if (L.w < 800) {
    makeLink('founder-cortex', bezier({ x: founderC.x, y: founderC.y + 46 }, { x: cortexC.x, y: cortexC.y + 46 }, 0.25));
    makeLink('cortex-founder', bezier({ x: cortexC.x, y: cortexC.y + 58 }, { x: founderC.x, y: founderC.y + 58 }, 0.25), { rev: true });
  } else {
    makeLink('founder-cortex', bezier(f1, c1, -0.22));
    makeLink('cortex-founder', bezier(c2, f2, -0.22), { rev: true });
  }

  // CORTEX → ORQUESTRADOR (feixe principal + retorno governança)
  const [o1, o2] = edgeAnchor('cortex', 'orch');
  makeLink('cortex-orch', bezier(o1, o2, 0.18));
  makeLink('orch-cortex-gov', bezier({ x: o2.x + 70, y: o2.y }, { x: o1.x + 70, y: o1.y }, -0.3), { gov: true, rev: true, flash: false });

  // FUNDADOR → ORQUESTRADOR (mandato, tracejado subtil)
  const gov = makeLink('founder-orch', bezier(
    { x: founderC.x + (L.w < 800 ? 0 : 90), y: founderC.y + 44 },
    { x: orchC.x - (L.w < 800 ? 150 : 170), y: orchC.y - 22 }, 0.3), { flash: false });
  gov.querySelector('.base').setAttribute('stroke-dasharray', '3 7');
  gov.querySelector('.beam').style.opacity = '.35';

  // ORQUESTRADOR → 8 PILARES
  for (const d of state.bundle.divisions) {
    const [a, b] = edgeAnchor('orch', 'div:' + d.id);
    const g = makeLink('orch-' + d.id, bezier(a, b, d.id.length % 2 ? 0.16 : -0.16));
    // gargalo (modo tradicional): ícone no meio do conector
    const mid = bezierPoint(a, b, d.id.length % 2 ? 0.16 : -0.16, 0.5);
    const bn = document.createElementNS(NS, 'g');
    bn.setAttribute('class', 'bneck');
    const s = 11;
    bn.innerHTML = `<circle class="bn-ring" cx="${mid.x}" cy="${mid.y}" r="${s + 3}"></circle>
      <circle class="bn-dot" cx="${mid.x}" cy="${mid.y}" r="${s}"></circle>
      <path class="bn-x" d="M ${mid.x - 4} ${mid.y - 4} L ${mid.x + 4} ${mid.y + 4} M ${mid.x + 4} ${mid.y - 4} L ${mid.x - 4} ${mid.y + 4}"></path>`;
    g.appendChild(bn);
  }
}

/* ---------------- atividade por cenário ---------------- */
export function setScenarioActivity(scenario, mob) {
  // chips do orquestrador
  const orchChips = document.getElementById('orchChips');
  const rbNote = mob.matchedRunbooks.length
    ? `<span class="hub-chip" title="${mob.matchedRunbooks.map(r => r.title).join(', ')}">${icon('route')} runbook: ${mob.matchedRunbooks[0].slug}</span>`
    : '';
  orchChips.innerHTML =
    `<span class="hub-chip">${icon('network')} <b>${mob.divisions.length}</b> divisões</span>
     <span class="hub-chip">${icon('bot')} <b>${mob.agentCount}</b> agentes mobilizados</span>
     <span class="hub-chip">${icon('list-tree')} <b>${(scenario.steps || []).length}</b> passos</span>
     <span class="hub-chip">${icon('hand')} <b>${(scenario.humanLocks || []).length}</b> travas A2/A3</span>` + rbNote;

  // chips do cortex
  const mem = state.bundle.memory;
  document.getElementById('cortexChips').innerHTML =
    `<span class="hub-chip">${icon('database')} <b>${mem.rules.length}</b> regras</span>
     <span class="hub-chip">${icon('brain')} ${mem.cortex.sources.length} fontes</span>
     <span class="hub-chip">${icon('shield-check')} ${mem.lifecycle.rows.length} gates</span>`;

  // painel de regras: 3 regras relevantes para o cenário
  const rulesEl = document.getElementById('rulesList');
  const hay = (scenario.title + ' ' + (scenario.problem || '') + ' ' + (scenario.nextAction || '')).toLowerCase();
  const scored = mem.rules
    .map(r => ({ r, s: r.tags.reduce((n, t) => n + (hay.includes(t) ? 1 : 0), 0) }))
    .sort((a, b) => b.s - a.s || (a.r.id < b.r.id ? -1 : 1));
  const picked = [];
  for (const { r, s } of scored) { if (s > 0 || picked.length < 2) picked.push(r); if (picked.length >= 3) break; }
  rulesEl.innerHTML = picked.map(r =>
    `<div class="rule-line"><span class="rid">${r.id}</span><span>${r.text}</span><span class="src">${r.source.split(' ')[0]}</span></div>`
  ).join('');

  // chips de agentes por pilar
  for (const d of state.bundle.divisions) {
    const card = nodeEls['div:' + d.id];
    const agentsEl = card.querySelector('[data-agents]');
    const toolsEl = card.querySelector('[data-tools]');
    const agents = mob.agentsByDivision[d.id] || [];
    const isActive = mob.divisions.includes(d.id);
    card.classList.toggle('active', isActive);
    const show = agents.slice(0, 3);
    let html = show.map(a =>
      `<span class="agent-chip ${isActive ? '' : 'idle'}" data-agent="${a.slug}" title="${a.name} — ${a.description}"><span class="em">${a.emoji || '•'}</span>${shortName(a, 22)}</span>`
    ).join('');
    if (agents.length > 3) html += `<span class="agent-chip more ${isActive ? '' : 'idle'}">+${agents.length - 3}</span>`;
    if (!agents.length) html = `<span class="agent-chip more idle">sem agente em foco</span>`;
    agentsEl.innerHTML = html;
    agentsEl.querySelectorAll('[data-agent]').forEach(chip => {
      chip.addEventListener('click', (ev) => { ev.stopPropagation(); openAgent(chip.dataset.agent); });
    });
    // "ícones de ferramentas": emojis do elenco mobilizado + contagem
    const ems = agents.slice(0, 4).map(a => `<span class="tool-dot" title="${a.name}">${a.emoji || '◦'}</span>`).join('');
    toolsEl.innerHTML = ems + (isActive ? `<span class="pillar-sub" style="margin-left:4px">+ ${Math.max(0, agents.length - 4)} em reserva</span>` : '');
  }
}

/* ---------------- câmara: fit, pan, zoom, foco ---------------- */
function fitView(keepUser = false) {
  if (!currentLayout) return;
  const r = viewport.getBoundingClientRect();
  const fit = Math.min(r.width / currentLayout.w, r.height / currentLayout.h);
  const k = fit * (keepUser ? view.user.k : 1);
  const ux = keepUser ? view.user.x : 0, uy = keepUser ? view.user.y : 0;
  const tx = (r.width - currentLayout.w * fit) / 2 + ux;
  const ty = (r.height - currentLayout.h * fit) / 2 + uy;
  view = { ...view, scale: k, x: tx, y: ty };
  applyTransform();
}

function baseOffsets() {
  const r = viewport.getBoundingClientRect();
  const fit = Math.min(r.width / currentLayout.w, r.height / currentLayout.h);
  return { r, fit, bx: (r.width - currentLayout.w * fit) / 2, by: (r.height - currentLayout.h * fit) / 2 };
}

function applyTransform() {
  stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
}

function clampUser() {
  view.user.k = Math.min(3.2, Math.max(0.6, view.user.k));
}

function onWheel(e) {
  e.preventDefault();
  const { r, fit, bx, by } = baseOffsets();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  // ponto lógico sob o cursor (mantém-se fixo durante o zoom)
  const px = (mx - bx - view.user.x) / (fit * view.user.k);
  const py = (my - by - view.user.y) / (fit * view.user.k);
  view.user.k = Math.min(3.2, Math.max(0.6, view.user.k * (1 - e.deltaY * 0.0016)));
  clampUser();
  const k = fit * view.user.k;
  view.user.x = mx - bx - px * k;
  view.user.y = my - by - py * k;
  fitView(true);
}

let dragging = null;
function onPointerDown(e) {
  if (e.button !== 0) return;
  dragging = { sx: e.clientX, sy: e.clientY, ux: view.user.x, uy: view.user.y, moved: false };
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp, { once: true });
}
function onPointerMove(e) {
  if (!dragging) return;
  const dx = e.clientX - dragging.sx, dy = e.clientY - dragging.sy;
  if (Math.abs(dx) + Math.abs(dy) > 4) dragging.moved = true;
  view.user.x = dragging.ux + dx;
  view.user.y = dragging.uy + dy;
  fitView(true);
}
function onPointerUp() {
  window.removeEventListener('pointermove', onPointerMove);
  setTimeout(() => { dragging = null; }, 0);
}

export function resetCamera() {
  view.user = { x: 0, y: 0, k: 1 };
  state.focusedDivision = null;
  for (const d of state.bundle.divisions) nodeEls['div:' + d.id].classList.remove('active');
  fitView(false);
}

export function focusDivision(divId, { openDrawer = false } = {}) {
  state.focusedDivision = divId;
  for (const d of state.bundle.divisions) {
    nodeEls['div:' + d.id].classList.toggle('active', d.id === divId);
  }
  const { r, fit, bx, by } = baseOffsets();
  const uk = 2.0;
  const c = center('div:' + divId);
  // centra o pilar no viewport (ligeiramente acima do meio, a fugir à barra inferior)
  const targetY = r.height * 0.42;
  view.user.k = uk;
  const k = fit * uk;
  view.user.x = r.width / 2 - bx - c.x * k;
  view.user.y = targetY - by - c.y * k;
  fitView(true);
  if (openDrawer && window.__openDivision) window.__openDivision(divId);
}

export function pulseDivision(divId) {
  const card = nodeEls['div:' + divId];
  if (!card) return;
  card.classList.remove('pulse');
  void card.offsetWidth;
  card.classList.add('pulse');
  // anel de pulso no SVG
  const c = center('div:' + divId);
  const ring = document.createElementNS(NS, 'circle');
  ring.setAttribute('cx', c.x); ring.setAttribute('cy', c.y); ring.setAttribute('r', 70);
  ring.setAttribute('class', 'pulse-ring animate');
  sparksG.appendChild(ring);
  setTimeout(() => ring.remove(), 950);
  // flash nos feixes que chegam ao pilar
  const link = linksG.querySelector(`[data-link="orch-${divId}"]`);
  if (link) { link.classList.remove('flash'); void link.getBoundingClientRect(); link.classList.add('flash'); }
}

export function flashAllLinks() {
  for (const g of linksG.querySelectorAll('.link')) {
    g.classList.remove('flash'); void g.getBoundingClientRect(); g.classList.add('flash');
  }
}

/* ---------------- drawer do agente ---------------- */
export function openAgent(slug) {
  if (window.__openAgent) window.__openAgent(slug);
}
