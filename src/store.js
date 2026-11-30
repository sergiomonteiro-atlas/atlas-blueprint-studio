/* store.js — estado global, mobilização de divisões/agentes e utilidades partilhadas.
   A taxonomia de mobilização vem do bundle (scripts/sync-atlas-data.py), pelo que o
   parser do Chat-to-Blueprint usa EXATAMENTE as mesmas regras do sincronizador. */

const BASE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');

export const state = {
  bundle: null,
  sop: null,                 // carregado em lazy (4.3 MB)
  scenario: null,
  mobilization: null,
  mode: 'native',            // traditional | first | native
  aspect: '16:9',
  presentation: false,
  focusedDivision: null,
  customScenarios: [],       // blueprints criados no Chat-to-Blueprint
};

/* ---------- carregamento ---------- */
export async function loadBundle() {
  const res = await fetch('public/data/atlas-bundle.json');
  if (!res.ok) throw new Error('atlas-bundle.json: HTTP ' + res.status);
  state.bundle = await res.json();
  try {
    const saved = JSON.parse(localStorage.getItem('atlas-bp-custom-v1') || '[]');
    if (Array.isArray(saved)) state.customScenarios = saved;
  } catch { /* localStorage indisponível: seguir sem blueprints guardados */ }
  return state.bundle;
}

let sopPromise = null;
export function loadSOP() {
  if (!sopPromise) {
    sopPromise = fetch('public/data/atlas-sop.json')
      .then(r => r.json())
      .then(j => { state.sop = j.agents; return state.sop; })
      .catch(e => { sopPromise = null; throw e; });
  }
  return sopPromise;
}

export function allScenarios() {
  const custom = state.customScenarios.map(s => ({ ...s, source: s.source || 'custom' }));
  return [...custom, ...state.bundle.scenarios];
}

export function getScenario(id) {
  return allScenarios().find(s => s.id === id) || null;
}

export function persistCustom() {
  try { localStorage.setItem('atlas-bp-custom-v1', JSON.stringify(state.customScenarios)); } catch { /* noop */ }
}

/* ---------- índices ---------- */
let agentIndex = null;
export function agentsBySlug() {
  if (!agentIndex) {
    agentIndex = {};
    for (const a of state.bundle.agents) agentIndex[a.slug] = a;
  }
  return agentIndex;
}

let divIndex = null;
export function divisionsById() {
  if (!divIndex) {
    divIndex = {};
    for (const d of state.bundle.divisions) divIndex[d.id] = d;
  }
  return divIndex;
}

/* ---------- mobilização (a SPA usa a MESMA taxonomia que o sync) ---------- */
const patCache = new Map();
function compile(patterns) {
  let arr = patCache.get(patterns);
  if (!arr) {
    arr = patterns.map(p => new RegExp(p, 'i'));
    patCache.set(patterns, arr);
  }
  return arr;
}

export function scenarioText(s) {
  return [
    s.title || '', s.problem || '', s.thesis || '', s.summary || '',
    s.nextAction || '', (s.tags || []).join(' '),
  ].join(' ');
}

/** Devolve as 8 divisões (com score) e os agentes mobilizados para um cenário. */
export function mobilize(scenario) {
  const hay = scenarioText(scenario);
  const scored = [];
  for (const d of state.bundle.divisions) {
    let score = 0;
    for (const re of compile(d.keywords)) if (re.test(hay)) score++;
    if (score > 0) scored.push({ id: d.id, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const top8 = scored.slice(0, 8).map(x => x.id);
  // garantir 8 pilares: completar com divisões por ordem natural do divisions.json
  for (const d of state.bundle.divisions) {
    if (top8.length >= 8) break;
    if (!top8.includes(d.id)) top8.push(d.id);
  }

  // roster de runbook, se o cenário casar com um (log de orquestração honesto)
  const matchedRunbooks = [];
  for (const rb of state.bundle.runbooks) {
    let hits = 0;
    for (const re of compile(rb.keywords)) if (re.test(hay)) hits++;
    if (hits >= 2) matchedRunbooks.push(rb);
  }

  // agentes: (1) slugs dos rosters que pertencem às divisões mobilizadas;
  //          (2) top-matches descrição × cenário dentro de cada divisão.
  const bySlug = agentsBySlug();
  const rosterSlugs = new Set();
  for (const rb of matchedRunbooks) for (const g of rb.roster) for (const slug of g.agents) rosterSlugs.add(slug);

  const agentsByDivision = {};
  for (const divId of top8) {
    const list = [];
    const inDiv = state.bundle.agents.filter(a => a.division === divId);
    for (const a of inDiv) if (rosterSlugs.has(a.slug)) list.push({ agent: a, score: 100 });
    if (list.length < 4) {
      for (const a of inDiv) {
        if (rosterSlugs.has(a.slug)) continue;
        let score = 0;
        const text = (a.name + ' ' + a.description + ' ' + (a.highlights || []).join(' ')).toLowerCase();
        for (const re of compile(state.bundle.divisions.find(d => d.id === divId).keywords)) {
          if (re.test(text)) score += 1;
        }
        if (score > 0) list.push({ agent: a, score: score + (a.runbooks.length ? 1 : 0) });
      }
    }
    // fallback: agentes com runbooks, depois os primeiros da divisão
    if (list.length < 3) {
      for (const a of inDiv) {
        if (list.some(x => x.agent.slug === a.slug)) continue;
        list.push({ agent: a, score: a.runbooks.length ? 1.5 : 0.5 });
        if (list.length >= 3) break;
      }
    }
    list.sort((a, b) => b.score - a.score);
    agentsByDivision[divId] = list.slice(0, 6).map(x => x.agent);
  }

  const agentCount = Object.values(agentsByDivision).reduce((n, l) => n + l.length, 0);
  return { divisions: top8, agentsByDivision, matchedRunbooks, agentCount };
}

/* ---------- travas humanas (mesmas expressões do sync) ---------- */
let lockRes = null;
export function lockRegexes() {
  if (!lockRes) {
    const L = state.bundle.memory.locks;
    lockRes = {
      strong: L.strong.map(p => new RegExp(p, 'i')),
      weak: L.weak.map(p => new RegExp(p, 'i')),
      reviewWord: new RegExp(L.reviewWord[0], 'i'),
      exclude: L.exclude.map(p => new RegExp(p, 'i')),
      kinds: L.kinds.map(k => ({ ...k, patterns: k.patterns.map(p => new RegExp(p, 'i')) })),
      generic: L.generic, titles: L.titles,
    };
  }
  return lockRes;
}

/** Extrator de travas humanas para texto livre (parser offline do Chat-to-Blueprint). */
export function extractLocks(text, limit = 6) {
  const R = lockRegexes();
  const out = [], perKind = {};
  const lines = text.split(/\n/);
  for (let raw0 of lines) {
    raw0 = raw0.trim();
    if (!raw0 || /^#|\||!\[|https?:\/\//.test(raw0)) continue;
    for (let seg of raw0.split(/(?<=[.!?:;])\s+/)) {
      seg = seg.replace(/^[-*•\d.)\s]+/, '').trim();
      if (seg.length < 12 || seg.length > 460) continue;
      const strong = R.strong.some(re => re.test(seg));
      const weak = R.weak.some(re => re.test(seg));
      if (!strong && !weak) continue;
      if (R.exclude.some(re => re.test(seg))) continue;
      if (!strong && !R.reviewWord.test(seg)) continue;
      let kind = R.generic.kind, level = R.generic.level;
      for (const k of R.kinds) if (k.patterns.some(re => re.test(seg))) { kind = k.kind; level = k.level; break; }
      if ((perKind[kind] || 0) >= 2) continue;
      perKind[kind] = (perKind[kind] || 0) + 1;
      out.push({ kind, level, quote: seg.length > 260 ? seg.slice(0, 257) + '…' : seg });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function lockTitle(kind) { return (lockRegexes().titles || {})[kind] || 'Revisão humana obrigatória'; }

/* ---------- métricas de simulação ---------- */
const MODE_FACTORS = {
  traditional: { cycle: 1.0, cost: 100, autonomy: 15, unit: ' d' },
  first:       { cycle: 0.34, cost: 46, autonomy: 55, unit: ' d' },
  native:      { cycle: 0.09, cost: 19, autonomy: 92, unit: ' d' },
};

export function metricsFor(scenario, mode) {
  const steps = Math.max(1, (scenario.steps || []).length);
  const locks = (scenario.humanLocks || []).length;
  const baseDays = Math.max(2, Math.round(steps * 1.6 + locks * 0.8));
  const f = MODE_FACTORS[mode] || MODE_FACTORS.native;
  const cycleDays = Math.max(0.25, baseDays * f.cycle);
  const cycle = cycleDays >= 2
    ? Math.round(cycleDays) + f.unit
    : Math.round(cycleDays * 24) + ' h';
  const costIdx = Math.round(f.cost + (locks * 4) * (mode === 'traditional' ? 1 : mode === 'first' ? 0.5 : 0.15));
  const autonomy = Math.max(8, Math.min(96, Math.round(f.autonomy - locks * (mode === 'native' ? 3.5 : 1))));
  return { cycle, cost: costIdx + '%', autonomy: autonomy + '%', baseDays, f };
}

/* ---------- mini-renderer de markdown (drawer) ---------- */
function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export function mdToHtml(src) {
  const lines = esc(src || '').split(/\r?\n/);
  const out = [];
  let inCode = false, inList = false, inQuote = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  const closeQuote = () => { if (inQuote) { out.push('</blockquote>'); inQuote = false; } };
  const inline = (t) => t
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  for (const line of lines) {
    if (/^```/.test(line)) {
      if (inCode) { out.push('</code></pre>'); inCode = false; }
      else { closeList(); closeQuote(); out.push('<pre><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(line); continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      closeList(); closeQuote();
      const lvl = Math.min(3, h[1].length);
      out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
      continue;
    }
    const li = line.match(/^\s*[-*+]\s+(.*)$/) || line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (li) {
      if (!inList) { closeQuote(); out.push('<ul>'); inList = true; }
      out.push(`<li>${inline(li[1])}</li>`);
      continue;
    }
    const q = line.match(/^>\s?(.*)$/);
    if (q) {
      closeList();
      if (!inQuote) { out.push('<blockquote>'); inQuote = true; }
      out.push(`<p>${inline(q[1])}</p>`);
      continue;
    }
    closeList(); closeQuote();
    if (line.trim() === '') continue;
    out.push(`<p>${inline(line)}</p>`);
  }
  if (inCode) out.push('</code></pre>');
  closeList(); closeQuote();
  return out.join('\n');
}

/* ---------- formatação ---------- */
export function shortName(agent, max = 26) {
  const n = agent.name || agent.slug;
  return n.length > max ? n.slice(0, max - 1) + '…' : n;
}

export function nowStamp(d = new Date()) {
  return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
}
