/* chat-builder.js — Chat-to-Blueprint: converte texto livre / dossier.md / record.json
   num cenário vivo. Parser 100% offline; refinamento GLM via OpenRouter é opcional. */

import { state, allScenarios, extractLocks, persistCustom, lockTitle } from './store.js';
import { icon } from './canvas.js';

const $ = (id) => document.getElementById(id);

export function initChatBuilder({ onScenarioCreated }) {
  const drawer = $('chatDrawer');

  const open = () => { drawer.classList.add('open'); $('chatInput').focus(); };
  const close = () => drawer.classList.remove('open');
  $('btnChat').addEventListener('click', open);
  $('chatClose').addEventListener('click', close);

  $('chatDemo').addEventListener('click', () => {
    $('chatInput').value = DEMO;
    $('chatStatus').textContent = 'exemplo carregado — GERAR BLUEPRINT para ver no mapa';
  });
  $('chatClear').addEventListener('click', () => {
    $('chatInput').value = '';
    $('chatResult').innerHTML = '';
    $('chatStatus').textContent = '';
  });

  $('chatBuild').addEventListener('click', async () => {
    const text = $('chatInput').value.trim();
    if (!text) { setStatus('cola texto, um dossier.md ou um record.json primeiro.', true); return; }
    setStatus('a analisar localmente…', false, true);
    let result;
    try { result = parseInput(text); }
    catch (e) { setStatus('não consegui interpretar: ' + e.message, true); return; }
    showResult(result);
    finalize(result, onScenarioCreated);
  });

  $('chatLLM').addEventListener('click', async () => {
    const text = $('chatInput').value.trim();
    if (!text) { setStatus('cola texto primeiro.', true); return; }
    const key = $('chatKey').value.trim();
    const model = $('chatModel').value.trim() || '~z-ai/glm-latest';
    if (!key) { setStatus('insere uma API key OpenRouter (ou usa o parser local, que não precisa).', true); return; }
    setStatus('a contactar ' + model + ' via OpenRouter…', false, true);
    try {
      const record = await refineWithLLM(text, key, model);
      const result = fromRecord(record, 'llm');
      showResult(result);
      finalize(result, onScenarioCreated);
    } catch (e) {
      setStatus('LLM falhou (' + e.message + '). O parser local não precisa de rede — usa GERAR BLUEPRINT.', true);
    }
  });
}

function setStatus(msg, isErr = false, busy = false) {
  const el = $('chatStatus');
  el.innerHTML = (busy ? '<span class="spin"></span>' : '') + msg;
  el.style.color = isErr ? '#FCA5A5' : '';
}

function finalize(result, onScenarioCreated) {
  result.id = nextBlueprintId();
  state.customScenarios.unshift(result);
  persistCustom();
  setStatus(`blueprint ${result.id} criado — a renderizar no mapa…`);
  if (onScenarioCreated) onScenarioCreated(result.id);
}

function nextBlueprintId() {
  const nums = state.customScenarios
    .map(s => /^BP-(\d+)$/.exec(s.id))
    .filter(Boolean).map(m => +m[1]);
  return 'BP-' + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0');
}

/* ---------- deteção de formato ---------- */
export function parseInput(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed);
      return fromRecord(Array.isArray(json) ? json[0] : json, 'json');
    } catch { /* não é JSON válido: segue heurístico */ }
  }
  return fromText(trimmed);
}

/* ---------- heurística offline (texto livre / dossier.md) ---------- */
const SECTION_RE = { problem: /problem|problema|contexto|thesis|tese|resumo|summary|descri/i };

export function fromText(text) {
  const lines = text.split(/\r?\n/);
  // título: primeiro heading #, ou primeira linha não vazia sem "**" no fim
  let title = '';
  const h1 = lines.find(l => /^#{1,2}\s+/.test(l));
  if (h1) title = h1.replace(/^#{1,2}\s+/, '').replace(/^\[.*?\]\s*/, '').trim();
  if (!title) {
    const first = lines.find(l => l.trim() && !/^[-*#\d]/.test(l.trim()));
    title = (first || 'Blueprint sem título').split(/[.!?:—–]/)[0].trim().slice(0, 110);
  }
  title = title.replace(/\*\*/g, '').trim();

  const problem = grabSection(text, /^(#+\s*)?.*(problem|problema|contexto|executive brief|intake)\b/i) || firstParagraph(text);
  const thesis = grabSection(text, /(thesis|tese|consolidated thesis|hypothesis|hip[óo]tese)/i) || '';
  const next = grabSection(text, /^(#+\s*)?.*(next|pr[óo]ximo|plano|plan|workflow|agenda|research)/i) || '';

  const steps = extractSteps([
    ...(arrowChain(text) ? [arrowChain(text)] : []),
    ...bulletList(next || text),
    ...sentenceSplit(next || problem || ''),
  ].filter(Boolean));

  const locks = extractLocks(text, 6);
  const kind = /\bventure|candidat/i.test(text) ? 'venture'
    : /\bpilot|piloto\b/i.test(text) ? 'product'
    : /\boperations?|departament|departamento\b/i.test(text) ? 'internal'
    : 'discovery';
  const status = /\binbox\b/i.test(text) ? 'inbox'
    : /\bresearch|pesquisa\b/i.test(text) ? 'research' : 'inbox';

  const tags = [...new Set((text.toLowerCase().match(/#[a-zà-ÿ][\wà-ÿ-]{2,}/g) || [])
    .concat((text.toLowerCase().match(new RegExp('\\b(' + TAG_HINT + ')\\b', 'g')) || [])))].slice(0, 8);

  return {
    id: '', source: 'text', title, kind, status,
    summary: (problem || title).slice(0, 280),
    problem: problem.slice(0, 1100), thesis: thesis.slice(0, 700),
    nextAction: next.slice(0, 700),
    steps, humanLocks: locks, tags,
    nextReview: /20\d\d-\d\d-\d\d/.exec(text)?.[0] || null,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}

const TAG_HINT = 'discovery|venture|procurement|sales|marketing|commerce|media|finance|insurance|accounting|tax|research|workforce|automation|trading|quant|community|editorial|clips|gaming|agency|tender|eligibility|affiliat|logistics|knowledge';

function firstParagraph(text) {
  for (const p of text.split(/\n\s*\n/)) {
    const clean = p.replace(/^#{1,6}\s.*$/m, '').trim();
    if (clean.length >= 40) return clean.replace(/\*\*/g, '').replace(/\n/g, ' ');
  }
  return text.slice(0, 400).replace(/\n/g, ' ');
}

function grabSection(text, headingRe) {
  const lines = text.split(/\r?\n/);
  let buf = [], on = false;
  for (const l of lines) {
    if (/^#{1,6}\s/.test(l) || /^\*\*[^*]+:\*\*/.test(l.trim())) {
      if (on) break;
      on = headingRe.test(l);
      continue;
    }
    if (on) buf.push(l);
    if (!/^#{1,6}\s/.test(l) && on && /^\*\*[^*]+:\*\*/.test(l.trim())) break;
  }
  const out = buf.join('\n').trim();
  if (out) return out.replace(/\*\*/g, '').trim();
  // fallback: parágrafo solto a começar por "Problem:" / "Thesis:"
  const inline = text.match(new RegExp('(?:^|\\n)\\s*(?:\\*\\*)?(?:' + headingRe.source.slice(0, 60) + ')(?:\\*\\*)?[:\\s]\\s*([^\\n]{30,600})', 'i'));
  return inline ? inline[1].replace(/\*\*/g, '').trim() : '';
}

function arrowChain(text) {
  let best = null;
  for (const l of text.split(/\r?\n/)) {
    const s = l.trim();
    if (/^[#|>]/.test(s)) continue;
    if ((s.match(/→|->/g) || []).length >= 2 && (!best || s.length > best.length)) best = s;
  }
  return best ? best.replace(/\*\*/g, '').replace(/^[^:]{3,70}:\s*/, '') : '';
}

function bulletList(text) {
  const out = [];
  for (const l of (text || '').split(/\r?\n/)) {
    const m = l.match(/^\s*(?:[-*+•]|\d+[.)])\s+(.{10,220})$/);
    if (m && !/^https?:/.test(m[1])) out.push(m[1].replace(/\*\*/g, '').trim());
  }
  return out;
}

function sentenceSplit(text) {
  return (text || '').split(/(?<=[.!?;])\s+|\n+/).map(s => s.trim()).filter(s => s.length >= 14);
}

function extractSteps(candidates) {
  const clean = (s) => s.replace(/https?:\/\/\S+/g, '').replace(/[#*`]/g, '').replace(/\s+/g, ' ').replace(/^[^A-Za-zÀ-ÿ0-9]+/, '').trim().replace(/[.;:]+$/, '');
  const steps = candidates.map(clean).filter(s => s.length >= 8 && !/^(no|nenhum|n[aã]o|sem)\b[^.]{0,120}(autoriz|aprov|valid|public|activ|ativar)/i.test(s));
  const uniq = [...new Set(steps.map(s => s.toLowerCase()))].map(k => steps.find(s => s.toLowerCase() === k));
  return uniq.slice(0, 8).map(label => ({ label: label.slice(0, 58), detail: label.slice(0, 240) }));
}

/* ---------- record.json (schema Atlas v2) → cenário ---------- */
export function fromRecord(rec, source) {
  if (!rec || typeof rec !== 'object') throw new Error('JSON não é um objeto record');
  if (!rec.title) throw new Error('record sem "title"');
  const problem = rec.problem || rec.summary || rec.thesis || '';
  const next = rec.next_action || '';
  let steps = (rec.steps || []).map(s => typeof s === 'string' ? { label: s.slice(0, 58), detail: s.slice(0, 240) } : s);
  if (!steps.length) steps = extractSteps([...bulletList(next), ...sentenceSplit(next || problem)]);
  let locks = rec.human_locks || [];
  if (!locks.length) locks = extractLocks([rec.thesis, rec.summary, next, rec.dossier].filter(Boolean).join('\n'), 6);
  else locks = locks.map(l => ({ kind: l.kind || 'review_gate', level: l.level || 'A2', quote: (l.quote || l.text || '').slice(0, 260) }));
  const tax = rec.taxonomy || {};
  const tags = [...new Set([...(rec.tags || []), ...Object.values(tax).flat?.() || []])].slice(0, 10);
  return {
    id: '', source, title: String(rec.title), kind: rec.kind || 'discovery', status: rec.status || 'inbox',
    summary: (rec.summary || problem).slice(0, 280), problem: problem.slice(0, 1100),
    thesis: (rec.thesis || '').slice(0, 700), nextAction: next.slice(0, 700),
    steps, humanLocks: locks, tags, taxonomy: tax,
    nextReview: rec.next_review || null, createdAt: new Date().toISOString().slice(0, 10),
  };
}

/* ---------- refinamento opcional via OpenRouter ---------- */
async function refineWithLLM(text, key, model) {
  const schemaHint = {
    title: 'string', kind: 'discovery|business|venture|software|product|service|internal|technology|research|other',
    status: 'inbox|research|thesis_review|…', summary: 'string', thesis: 'string',
    next_action: 'string', tags: ['…'],
    steps: [{ label: '≤58 chars', detail: '≤240 chars' }],
    human_locks: [{ kind: 'signature_submission|legal_financial|venture_mandate|publish_contact|routines|account_access|deploy_install|review_gate', level: 'A2|A3', quote: 'citação literal' }],
  };
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: 'Converte o texto do utilizador num registo Atlas (JSON estrito, sem markdown). Campos: ' + JSON.stringify(schemaHint) + '. Regras: cita as travas humanas LITERALMENTE do texto; não inventes autorizações; passos = plano de execução ordenado; responde apenas com JSON válido.' },
        { role: 'user', content: text.slice(0, 14000) },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('HTTP ' + res.status + (body ? ' — ' + body.slice(0, 160) : ''));
  }
  const data = await res.json();
  let content = data.choices?.[0]?.message?.content || '';
  content = content.replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '').trim();
  const start = content.indexOf('{'), end = content.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('resposta sem JSON');
  return JSON.parse(content.slice(start, end + 1));
}

/* ---------- cartão de pré-visualização no drawer ---------- */
function showResult(r) {
  const divs = r.divisions || [];
  $('chatResult').innerHTML = `
    <div class="parse-result">
      <div style="display:flex;align-items:center;gap:8px">
        <span style="color:#6EE7B7">${icon('circle-check')}</span>
        <b style="font-size:13px">${r.title}</b>
      </div>
      <div class="mono" style="font-size:9.5px;color:var(--ink-faint);margin:6px 0 8px">
        kind=${r.kind} · status=${r.status} · ${r.steps.length} passos · ${r.humanLocks.length} travas A2/A3${divs.length ? ' · ' + divs.length + ' divisões' : ''}
      </div>
      <div style="font-size:11px;color:var(--ink-dim);line-height:1.5">${(r.summary || '').slice(0, 220)}</div>
      <div style="margin-top:8px">${r.humanLocks.slice(0, 3).map(l =>
        `<span class="hub-chip"><b>${l.level}</b> ${lockTitle(l.kind)}</span>`).join('')}</div>
    </div>`;
}

const DEMO = `# Pilot: Atlas Front Desk — Recepção agêntica para clínicas dentárias em Portugal

Problem: clínicas dentárias pequenas perdem chamadas e marcam mal porque quem atende está a tratar pacientes. Existe um serviço de recepção com agentes de voz + WhatsApp que marca, reagenda, confirma e responde a FAQs com revisão humana.

Consolidated thesis: um piloto numa clínica pode reduzir chamadas perdidas >30% ao custo de <150 EUR/mês, mantendo a pessoa responsável pela confirmação de marcações sensíveis.

Next action:
1. Validar requisitos da Ordem dos Médicos Dentistas e RGPD para gravações.
2. Escolher stack de voz (Vapi ou Retell) e WhatsApp Business API.
3. Piloto de 30 dias numa clínica parceira com aprovação humana de cada marcação.
4. Medir chamadas perdidas, taxa de marcação e custo por consulta agendada.

Type: kind=product, status=research
Autonomy: A0-A3 para rascunhos e rotinas autorizadas; assinatura de contratos e preços são sempre aprovados por humanos. Nenhuma marcação é confirmada sem aprovação humana.`;
