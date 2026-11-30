#!/usr/bin/env python3
"""
sync-atlas-data.py — Atlas Blueprint Studio · sincronizador de dados (Fase 1)

Le (APENAS leitura) os tres repos irmaos e gera, dentro de atlas-blueprint-studio/:

  public/assets/atlas-mark.svg      copia byte-a-byte de AtlasDesk-Suite/gateway/assets/
  public/data/atlas-bundle.json     indice: divisoes, ferramentas, runbooks, agentes (metadados),
                                     camada de memoria (Atlas-Cortex), iniciativas e issues
                                     transformadas em cenarios simulaveis
  public/data/atlas-sop.json        texto integral do SOP + SOUL.md de cada agente
                                     (~4 MB; a SPA carrega-o em lazy ao abrir o drawer)

Python 3.8+, zero dependencias externas.  Uso:  python scripts/sync-atlas-data.py
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

STUDIO = Path(__file__).resolve().parent.parent
SYNC_VERSION = 1

# ---------------------------------------------------------------------------
# Taxonomia de mobilizacao. Cada entrada e um fragmento de regex (sintaxe comum
# a Python `re` e a JS `RegExp`), casado sem sensibilidade a maiusculas e apenas
# no INICIO de palavra. Vai no bundle: a SPA usa a MESMA tabela para escolher os
# 8 pilares e os agentes de qualquer cenario — inclusive os criados no
# Chat-to-Blueprint, que este script nunca viu.
# ---------------------------------------------------------------------------
DIVISION_KEYWORDS = {
    "academic": [
        "academic", r"cient[ií]fic", "literature review", "revis[aã]o de literatura", "bibliograf",
        "bibliograph", r"peer[- ]review", "curricul", "syllabus", "pedagog", "universit", "ensino",
        r"forma[çc][ãa]o", "educat", r"\bcursos?\b", "learning", "aprendizagem",
    ],
    "design": [
        "design", r"\bux\b", r"\bui\b", "usabilidade", "figma", "brand", "identidade visual",
        "wireframe", "prototyp", "design system", "typograph", "layout", r"\bvisual", "criativ",
        "creative", "motion", r"\barte\b", "thumbnail", "estilo", r"est[ée]tica",
    ],
    "engineering": [
        "software", "developer", "development", "desenvolv", "engenharia", r"\bapis?\b",
        "architecture", "backend", "frontend", r"\bcod(?:e|ing|er)", "devops", "infrastructure",
        "infraestrutura", "pipeline", "integration", r"integra[çc][ãa]o", "runtime", "deploy",
        "technical", r"tecnolog", r"\bstack\b", r"\bcli\b", "webhook", r"\bsdk\b", "reposit",
        "ffmpeg", r"\bworker", "deterministic", r"determin[ií]stic", "backtest", r"\bengine",
        r"\bscripts?\b", r"\bjson\b", r"\bsql\b", r"\bdocker", "kubernetes", r"\bopenclaw",
        r"\bhermes\b", r"\bcpu\b", "encoder", r"\brender", r"\bvision\b", r"\bwhisper",
    ],
    "finance": [
        r"financ", "accounting", "contabil", r"\bcfo\b", "billing", r"\binvoic", "fatura",
        "bookkeep", "fiscal", r"\btax", "imposto", r"\bbudget", r"or[çc]amento", "economic",
        "economia", "unit economics", r"marg(?:em|in)", "tesouraria", "trading", r"\bquant",
        "drawdown", r"\bbroker", "corretora", "reconcil", "reconcilia", r"\bcustos?\b",
        r"\bcosts?\b", "receita", "revenue model", "commiss", "insurance", r"seguros?", r"\bclaims\b",
        "sinistros", r"payments?\b", "pagamento", r"\bpric(?:e|ing)", "cash",
    ],
    "game-development": [
        "game dev", "game development", r"\bunity\b", "unreal", "godot", "roblox",
        r"\bblender\b", "level design", "gameplay", "game engine", "game designer", r"\bgames?\b",
        "narrative design", r"\bshaders?\b", r"\b3d\b", "world build",
    ],
    "gis": [
        r"\bgis\b", "geospatial", "geograph", r"\bgeo\b", "satellite", "remote sensing",
        r"\bmap\b", "mapping", r"\bmaps\b", "cartogra", "geojson", r"\bqgis\b", "terrain",
        "urban planning", "coordinates", "geolocal", r"jurisdiction", r"jurisdi[çc][ãa]o",
        "multi-country", r"geograph", r"spatial data",
    ],
    "healthcare": [
        "health", "medical", r"m[eé]dic", "clinical", r"cl[ií]nic", "patient", "paciente",
        r"\bhipaa\b", "diagnos", "pharma", "hospital", r"sa[uú]de", "telemedicine", "wellness",
        r"sa[uú]de mental", r"\bterap",
    ],
    "marketing": [
        "marketing", "growth", r"\bseo\b", r"\bcontent", r"conte[uú]do", "campaign", "campanha",
        "social media", "redes sociais", "funnel", r"\bemail", "newsletter", "copywrit",
        "community", "comunidade", r"audi[eê]ncia", "audience", "acquisition",
        r"aquisi[çc][ãa]o", "advertis", r"promo[çc][ãa]o", "viral", r"\bchannels?\b", r"\bcanais\b",
        "creator", "criador", "editorial", "youtube", r"\btiktok\b", "instagram", r"\bclips?\b",
        "highlights", "monetiz", r"publish", r"publica[çc][ãa]o", "distribution", "distribui",
        "media studio", "narration", r"\blegenda", r"\bstories\b",
    ],
    "paid-media": [
        "paid media", "media buying", r"\bppc\b", "google ads", r"\bmeta ads\b", "programmatic",
        "paid social", "ad spend", r"\broas\b", r"\bcro\b", "display ads", "remarketing",
        "paid acquisition", "performance marketing", "performance distribution", r"afiliad",
        "affiliate", r"\bpaid\b", r"\bepc\b", "advertising",
    ],
    "product": [
        r"product(?!ion)", r"\bmvp\b", "roadmap", "backlog", r"user stor", r"\bsprint",
        r"\bfeatures?\b", r"product[- ]market", r"\bproduto", "productized", r"\bscale\b",
        r"\bescala\b", r"\bpilots?\b", r"piloto", r"\bexperiment", r"experimento",
    ],
    "project-management": [
        "project management", "milestone", "stakeholder", r"\bdelivery\b", r"\bentrega",
        "coordina", r"\bgantt\b", "sprint planning", "risk register", r"\bprogram\b",
        "portfolio", "handoff", "governance", r"governan", "operating model", "project manager",
        r"\bplanning\b", r"\bplano\b", "timeline", "cronograma", "workstream", "bootstrap",
        r"\bmandate", r"mandato", r"\breceipt", "priorit", r"\bagenda\b",
    ],
    "research": [
        "research", "pesquisa", "discovery", r"\bdescoberta", "competitive",
        "intelligence", r"intelig[eê]ncia", "evidence", r"evid[eê]ncia", "hypothesis",
        r"hip[óo]tese", r"\btese\b", "validation", r"valida[çc][ãa]o", "benchmark", r"\bsources?\b",
        r"\bfontes\b", "investigat", r"\bstud(?:y|ies)", r"\bestudos?\b", "analys", r"an[aá]lise",
        "radar", r"\btrend", r"tend[eê]ncia", "retrieval", r"\bcurator", "curadoria",
        r"\bledger", r"fact[- ]check",
    ],
    "sales": [
        r"\bsales?\b", "vendas", r"\bpipeline\b", r"\bleads?\b", "prospect", "outreach",
        r"\bcrm\b", "qualification", r"qualifica[çc][ãa]o", r"\bproposals?\b", r"\bproposta",
        r"\bb2b\b", "revenue", r"\bsdr\b", r"\bquota", r"conversion", r"convers[aã]o",
        "customer acquisition", r"\btenders?\b", r"licita[çc][ãa]o", "procurement", r"\bcompras\b",
        "seller", "vendedor", r"\bclosing\b", "attribution", r"atribui[çc][ãa]o", "enrol",
        "eligibility", "elegibilidade", r"\beditais?\b", r"\bbidd?\w*", r"\bbid\b",
        r"e-?cnpj", "cnpj",
    ],
    "security": [
        "security", r"seguran[çc]a", "privacy", "privacidade", "compliance", "conformidade",
        r"\blegal", r"jur[ií]dic", r"\bgdpr\b", r"\brisks?\b", r"\brisco", "authenticat",
        "encryption", r"\bthreat", "vulnerab", r"iso 27001", r"soc 2", r"\bacl",
        "permission", r"permiss", "access class", r"\btokens?\b", "secret", "credential",
        "kill switch", r"\bfraud", "fraude", "regulat", r"licen[çc]a", "license", r"consent",
        "consentimento", "isolat", r"\btenant", r"\brights\b", r"direitos",
    ],
    "specialized": [
        "orchestrat", "orquestra", r"\bagents?\b", "agentic", "agentes", "automation",
        r"automa[çc][ãa]o", "workflow", "operations", r"opera[çc][õo]es", "strategy",
        r"estrat[ée]gia", "business model", r"modelo de neg[óo]cio", r"\bdata\b", r"\bdados\b",
        "analytics", "chief of staff", r"chefe de gabinete", "executive", r"\bdirectorate",
        "administration", r"administrat", r"\bback office", "customer service", "atendimento",
        "workforce", r"\bequipa", "department", "departamento", "capabilities", r"compet[eê]ncias",
        "digital agency", r"ag[eê]ncia", r"\bbusiness", r"neg[óo]cio", r"\bventur", r"\bcandidat",
        r"\bops\b", r"\boperat", r"\bcorporate", r"\bconsult", r"\bstaff\b",
        r"\bidentity\b", r"identidade", r"data privacy", r"change management", r"\bchief\b",
    ],
    "support": [
        "support", "suporte", "customer service", "helpdesk", r"\btickets?\b", "incident",
        "incidente", "maintenance", r"manuten[çc][ãa]o", r"\bsla\b", "onboarding", r"\bfaq\b",
        r"\bclaims\b", "sinistros", r"\brespond", r"\bresposta", "responder", r"\bhelp ?center",
        r"\bmembers?\b", r"\bmembros?\b", "beneficiar", r"\bkeep\b", r"\bbackup", r"\brollback",
        r"\bstatus updates?", r"\bmaintain",
    ],
    "testing": [
        "testing", r"\btestes?\b", r"\bqa\b", "quality assurance", r"\bquality\b", "qualidade",
        r"\be2e\b", "regression", "verification", r"verifica[çc][ãa]o", "reproducib", r"reproduz",
        r"evidence collector", r"walk[- ]forward", "reality check", r"\bci\b", r"\blint",
        r"dry[- ]run", r"performance test", r"\baudit", "auditoria", r"\btest", r"\bvalidat",
        r"\bchecks?\b", r"\breviewer", r"\bbenchmark",
    ],
}

# Runbooks NEXUS reais (strategy/runbooks.json): pistas que dizem quando um roster e relevante.
RUNBOOK_KEYWORDS = {
    "startup-mvp": [r"\bmvp\b", r"startup", r"product build", r"live product", r"prototype", r"piloto"],
    "enterprise-feature": [r"enterprise", r"compliance", r"\bfeatures?\b", r"existing product", r"multi-stakeholder"],
    "marketing-campaign": [
        r"campaign", r"campanha", r"marketing", r"\bchannels?\b", r"\bcanais\b", r"brand", r"\blaunch",
        r"acquisition", r"editorial", r"\bcontent",
    ],
    "incident-response": [r"incident", r"incidente", r"outage", r"post-mortem", r"production issue", r"on-call"],
}

# ---------------------------------------------------------------------------
# Travas humanas (A2/A3). GATE = o segmento afirma uma restricao de autoridade.
# TOPIC = o assunto da trava (define o cartel e o nivel A2/A3). As tres listas
# seguem no bundle para o parser local do Chat-to-Blueprint usar exatamente as
# mesmas regras. Tudo regex de uma linha, valida em Python `re` e em JS `RegExp`.
# ---------------------------------------------------------------------------
LOCK_STRONG = [
    r"\bno\s+[^\n.]{3,90}?\s+(?:(?:is|are)\s+)?authorized\b",
    r"\bno\s+(?:venture|candidate|budget|mvp|external|new|store|campaign|prospect|bidding|signature)[^\n.]{0,140}\.\s*$",
    r"\bnot\s+authorized\b",
    r"\buntil\s+(?:separately\s+)?authorized\b",
    r"\brequires?\s+(?:named\s+|real\s+|separate\s+|explicit\s+|specific\s+|material\s+)*"
    r"(?:human|approval|authorization|authorisation)\b",
    r"\bhuman\s+(?:approval|review|control|decision)\b",
    r"\bhuman[/\- ](?:approval|review|control|curator)\b",
    r"\bsponsor\b.{0,60}\bapprov",
    r"\bwithout\s+(?:specific\s+|separate\s+|explicit\s+|proven\s+)?"
    r"(?:authorization|approval|mandate|grant|\bacl\b)\b",
    r"\bnot\s+approved\b",
    r"\bdo\s+not\s+(?:launch|spend|publish|deploy|contact|activate|create|run)\b",
    r"\bremain\s+human[- ]controlled\b",
    r"\brequires?\s+human\b",
    r"\bsem\s+(?:autoriza[çc][ãa]o|altera[çc][õo]es|full\s+access|prune|aprova[çc][ãa]o|licen[çc]a|\bacl\b|consentimento)\b",
    r"\bn[aã]o\s+(?:ativar|autoriz|aprova|criar|publicar|conectar|promete|fechar|instalar|modificar|misturar|declarar|recriar|substituir|eliminar|expor|abrir|importar|garante)\b",
    r"\bnenhum(?:a|es|as)?\b.{0,80}\b(?:autorizad|aprovad|or[çc]amento|mandato)\b",
    r"\b(?:exige|exigem|requer|requerem)\b.{0,60}\baprova[çc][ãa]o\b",
    r"\baprova[çc][ãa]o\s+(?:humana|autenticada|expl[ií]cita)\b",
    r"\bsem\s+autoaltera[çc][ãa]o\b",
    r"\bno\s+(?:schedule|automatic|auto)\b.{0,30}\b(?:activation|approvals?|routines?)\b",
]
# Marcadores "fracos": so contam se o segmento tambem fala de revisao/aprovacao
# (evita falsos positivos como "The model must account for ... human review time").
LOCK_WEAK = [
    r"\bhuman\s+review\b", r"\bhuman[/\-]curator\s+review\b", r"\bhuman-in-the-loop\b",
    r"\brevis[aã]o\s+humana\b", r"\bsupervis[aã]o humana\b", r"\bcurator\s+review\b",
    r"\bbefore\s+(?:merge|merging|publish|publishing|contact|production|invest|launch|alterar|acting)\b",
    r"\bantes\s+(?:de|da|do|das|dos)\b",
]
LOCK_REVIEW_WORD = (
    r"revis|review|aprova|approv|valida|confirma|verifica|autoriz|curador|curator|human|humana|\bgate"
)
LOCK_EXCLUDE = [
    r"(?:must|should|to)\s+account\s+for", r"\bmeasur(?:e|es|ing)\b", r"\bhuman\s+review\s+time\b",
    r"human[- ]review\s+cost", r"[ée]\s+exemplo\s+n[aã]o\s+aprovado", r"\bwas\s+not\s+(?:yet\s+)?validated\b",
    r"\bmay\s+support\b", r"\brisk\s+register\b",
]
LOCK_KINDS = [
    ("signature_submission", "A3", [
        r"signature", r"assinatura", r"submiss", r"\bbidding\b", r"\bbids?\b", r"\bconcursos?\b",
        r"candidatura", r"representation",
    ]),
    ("legal_financial", "A3", [
        r"contract", r"contrato", r"financial\s+commit", r"material\s+spend", r"\bbudget", r"or[çc]amento",
        r"\blegal\b", r"jur[ií]dic", r"\btax", r"e-?cnpj", r"cnpj", r"beneficiar", r"gastar", r"\bspend",
        r"negocia", r"corretora", r"insurance", r"\bseguro", r"chave\s+de", r"licen[çc]a", r"license",
    ]),
    ("venture_mandate", "A3", [
        r"\bventure", r"execution\s+mandate", r"\bmandato", r"\bmvp\b", r"\bhandoff\b",
        r"reconhecimento", r"\bpilots?\b", r"piloto", r"\bequipa\b",
    ]),
    ("autonomy_boundary", "A3", [
        r"\ba4\b", r"\bscale\b", r"autoaltera", r"autopilot", r"full\s+autonom", r"autonomous\s+binding",
    ]),
    ("publish_contact", "A2", [
        r"publish", r"publication", r"publica", r"\blaunch", r"lan[çc]a", r"\bcontact", r"\bcontat",
        r"outreach", r"dispatch", r"\benvio", r"campaign", r"campanha", r"\bupload", r"prospect",
        r"\bsend\b", r"\bsale\b", r"\benrol",
    ]),
    ("routines", "A2", [
        r"rotinas", r"\broutines?\b", r"\bautomatic\b", r"automatica", r"scheduler", r"control\s+plane",
        r"\bautopilot", r"\bci\b", r"activation",
    ]),
    ("account_access", "A2", [
        r"account", r"\bcontas\b", r"credential", r"credencia", r"\bscopes?\b", r"full\s+access",
        r"\bprune\b", r"\bacl\b", r"permission", r"permiss", r"\btokens?\b", r"consentimento",
        r"\bowner\b",
    ]),
    ("deploy_install", "A2", [
        r"deploy", r"install", r"instalar", r"plataform", r"\bativa", r"side\s+effects?", r"\bcore\b",
        r"\bstack\b", r"\bmerge\b", r"\bpr\b", r"cat[áa]logo", r"\btenant\b", r"configura",
    ]),
]
LOCK_GENERIC = ("review_gate", "A2")
LOCK_TITLES = {
    "signature_submission": "Assinatura ou submissão externa",
    "legal_financial": "Compromisso legal ou financeiro",
    "venture_mandate": "Reconhecimento de venture / mandato de execução",
    "autonomy_boundary": "Limite de autonomia (A4 / Escala)",
    "publish_contact": "Publicação ou contacto externo",
    "routines": "Ativação de rotinas automáticas",
    "account_access": "Contas, credenciais e permissões",
    "deploy_install": "Instalação, deploy ou merge",
    "review_gate": "Revisão humana obrigatória",
}

# ---------------------------------------------------------------------------
# Utilidades de texto
# ---------------------------------------------------------------------------
LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
IMG_RE = re.compile(r"!\[[^\]]*\]\([^)]+\)")
TAG_RE = re.compile(r"</?[a-zA-Z][^>]*>")
ITALIC_RE = re.compile(r"(?<!\w)\*(?!\s)([^*\n]+)\*(?!\w)")
MOJIBAKE_HINT = re.compile(r"[\u00D4\u00C3\u00E2\u00D0\u00D1\u00D8\u00C5\u00C6\u251C\u2502\u2551\u252C]")
GARBAGE_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e\x0f\u0e00-\u0fff\u3400-\u9fff]")
SOUL_HEADER = re.compile(r"identity|learning.*memory|communication|style|critical.rule|rules.you.must.follow", re.I)
LIST_PREFIX_RE = re.compile(r"^\s*(?:[-*+•]|\d+[.)]|[a-z][.)])\s+")
FENCE_RE = re.compile(r"^(`{3,}|~{3,})")
PLAN_RE = re.compile(r"plan|valida|agenda|next|pr[óo]xim|\bsteps?\b|roadmap|workflow|pipeline|research|pesquisa|plano", re.I)
PROBLEM_RE = re.compile(r"problem|thesis|context|objeti|resumo|summary|descri|situa|current strategic|atualiza|scope", re.I)
CLASSIFY_RE = re.compile(r"type|classif|tipo|classifica", re.I)
NEXT_RE = re.compile(r"next|pr[óo]xim|\bsteps?\b|plano|agenda", re.I)
REVIEW_DATE_RE = re.compile(r"(20\d\d-\d\d-\d\d)")
META_LINE_RE = re.compile(r"^(?:historical reference|source|batch|prior reconciliation|scope|status)\b", re.I)


def read_text(path: Path):
    """utf-8-sig primeiro; fallback utf-16 (BOM ou little-endian); ultimo recurso cp1252.
    Devolve (texto, codec) para o relatorio final ser honesto sobre o que aconteceu."""
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig"), "utf-8"
    except UnicodeDecodeError:
        pass
    try:
        text = raw.decode("utf-16")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace"), "cp1252"
    if GARBAGE_RE.search(text):
        return raw.decode("cp1252", errors="replace"), "cp1252"
    return text, "utf-16"


def repair_mojibake(text: str) -> str:
    """Desfaz 'bytes UTF-8 lidos como cp850' (PowerShell pt-PT a gravar o gh em UTF-16).
    So aplicado quando o texto traz os caracteres-pista E a leitura inversa da UTF-8 valido."""
    if not text or not MOJIBAKE_HINT.search(text):
        return text
    try:
        return text.encode("cp850").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


def strip_md(text: str) -> str:
    text = TAG_RE.sub(" ", text)
    text = IMG_RE.sub(" ", text)
    text = LINK_RE.sub(r"\1", text)
    text = text.replace("**", "").replace("__", "")   # bold primeiro: evita asteriscos orfaos
    text = ITALIC_RE.sub(r"\1", text)
    text = text.replace("`", "").replace("*", "")     # o resto de '*' em prosa e enfase
    return re.sub(r"\s+", " ", text).strip()


def strip_quotes(s: str) -> str:
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in "\"'":
        return s[1:-1]
    if s.startswith("[") and s.endswith("]"):
        return s[1:-1]
    return s


def shorten(text: str, limit: int) -> str:
    text = text.strip()
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "…"


def sentences(text: str, hard_only: bool = False) -> list:
    """Quebra em nova-linha e em . ! ? : ; seguidos de espaco (clausulas curtas).
    Com hard_only so conta . ! ? — usado para regras, onde ';' separa ideias da MESMA regra."""
    out = []
    pattern = r"(?<=[.!?])\s+" if hard_only else r"(?<=[.!?:;])\s+"
    for line in text.splitlines():
        for part in re.split(pattern, line.strip()):
            part = part.strip()
            if part:
                out.append(part)
    return out


def split_frontmatter(text: str):
    """Frontmatter simples `chave: valor` (e tudo o que o corpus usa)."""
    m = re.match(r"^\ufeff?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*\r?\n?(.*)$", text, re.S)
    if not m:
        return {}, text
    fm, key = {}, None
    for line in m.group(1).splitlines():
        mm = re.match(r"^([A-Za-z_-]+):\s*(.*)$", line)
        if mm:
            key = mm.group(1)
            fm[key] = strip_quotes(mm.group(2).strip())
        elif key and line.startswith((" ", "\t", "-")):
            fm[key] = (fm[key] + " " + line.strip()).strip()
    return fm, m.group(2)


def split_sections(body: str) -> list:
    """Seccoes por cabecalho `#`…`######`, ignorando `#` dentro de code fences."""
    sections, buf, title, level = [], [], "", 0
    in_fence, marker = False, ""
    for line in body.splitlines():
        stripped = line.lstrip()
        if in_fence:
            buf.append(line)
            if stripped.startswith(marker):
                in_fence = False
            continue
        fm = FENCE_RE.match(stripped)
        if fm:
            in_fence, marker = True, fm.group(1)
            buf.append(line)
            continue
        hm = re.match(r"^(#{1,6})[ \t]+(.*)$", line)
        if hm:
            sections.append({"level": level, "title": title, "text": "\n".join(buf).strip()})
            title, level, buf = strip_md(hm.group(2)), len(hm.group(1)), []
            continue
        buf.append(line)
    sections.append({"level": level, "title": title, "text": "\n".join(buf).strip()})
    sections = [s for s in sections if s["title"] or s["text"]]
    return sections or [{"level": 0, "title": "", "text": body.strip()}]


def clean_heading(title: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"^[^A-Za-zÀ-ÿ]+", "", title)).strip() or title.strip()


def cut_details(text: str) -> str:
    return re.sub(r"<details>.*?</details>", " ", text, flags=re.S | re.I).strip()


def split_sop(body: str):
    """Espelha scripts/convert.sh (convert_openclaw): as seccoes ## de 'identity', 'learning & memory',
    'communication', 'style' e 'critical rules' formam o SOUL.md; as restantes (missao, entregaveis,
    workflow) formam o SOP. Devolve (soul, sop, seccoes)."""
    soul, sop, sections = [], [], []
    state = {"target": "sop", "title": "(preâmbulo)", "buf": []}

    def flush():
        chunk = "\n".join(state["buf"]).strip()
        if chunk:
            (soul if state["target"] == "soul" else sop).append(chunk)
            sections.append({"title": state["title"], "target": state["target"], "text": chunk})

    in_fence, marker = False, ""
    for line in body.splitlines():
        stripped = line.lstrip()
        if in_fence:
            state["buf"].append(line)
            if stripped.startswith(marker):
                in_fence = False
            continue
        fm = FENCE_RE.match(stripped)
        if fm:
            in_fence, marker = True, fm.group(1)
            state["buf"].append(line)
            continue
        hm = re.match(r"^##[ \t]+(.*)$", line)
        if hm:
            flush()
            state["buf"] = [line]
            state["title"] = clean_heading(hm.group(1))
            plain = re.sub(r"[^\w &]+", " ", hm.group(1))
            state["target"] = "soul" if SOUL_HEADER.search(plain) else "sop"
            continue
        state["buf"].append(line)
    flush()
    return "\n\n".join(soul), "\n\n".join(sop), sections


def first_paragraph(body: str) -> str:
    """'Resumo das primeiras linhas': o paragrafo introdutorio logo a seguir ao H1."""
    started, buf = False, []
    has_h1 = bool(re.search(r"^#\s+\S", "\n".join(body.splitlines()[:6]), re.M))
    for line in body.splitlines():
        s = line.strip()
        if not started:
            if s.startswith("#") or (not has_h1 and s):
                started = True
            continue
        if not s:
            if buf:
                break
            continue
        if s.startswith("#"):
            break
        buf.append(s)
    return shorten(strip_md(" ".join(buf)), 300)


def mission_highlights(sections: list) -> list:
    for sec in sections:
        if sec["target"] != "sop":
            continue
        if not re.search(r"mission|purpose|role|responsibilit|overview|what you do", sec["title"], re.I):
            continue
        subs = [clean_heading(h) for h in re.findall(r"^###\s+(.+)$", sec["text"], re.M)]
        if subs:
            return [shorten(s, 90) for s in subs[:4]]
        bullets = [shorten(strip_md(b), 90) for b in re.findall(r"^\s*[-*+]\s+(.+)$", sec["text"], re.M)]
        return bullets[:4]
    return []


# ---------------------------------------------------------------------------
# Travas humanas e passos
# ---------------------------------------------------------------------------
STRONG_RE = [re.compile(p, re.I) for p in LOCK_STRONG]
WEAK_RE = [re.compile(p, re.I) for p in LOCK_WEAK]
EXCLUDE_RE = [re.compile(p, re.I) for p in LOCK_EXCLUDE]
REVIEW_WORD_RE = re.compile(LOCK_REVIEW_WORD, re.I)
KIND_RE = [(k, lv, [re.compile(p, re.I) for p in pats]) for k, lv, pats in LOCK_KINDS]


def segments(text: str):
    in_fence = False
    for raw in text.splitlines():
        line = raw.strip()
        if FENCE_RE.match(line):
            in_fence = not in_fence
            continue
        if in_fence or not line or line.startswith(("#", "|", "http", "![")):
            continue
        line = re.sub(r"^(?:>\s?)+", "", line)
        line = re.sub(r"</?(?:details|summary)>", "", line)
        line = LIST_PREFIX_RE.sub("", line).strip()
        if not line:
            continue
        for seg in sentences(line):
            yield seg


def extract_locks(text: str, limit: int = 6) -> list:
    locks, per_kind = [], {}
    for seg in segments(text):
        raw = strip_md(seg)
        if not (12 <= len(raw) <= 460) or raw.startswith("http"):
            continue
        strong = any(r.search(raw) for r in STRONG_RE)
        weak = any(r.search(raw) for r in WEAK_RE)
        if not (strong or weak):
            continue
        # Exclusoes valem para todos os matches: uma frase de metricas ou de contexto
        # ("must account for human review time") nao e uma trava, mesmo dizendo 'human review'.
        if any(r.search(raw) for r in EXCLUDE_RE):
            continue
        if not strong and not REVIEW_WORD_RE.search(raw):
            continue
        kind, level = LOCK_GENERIC
        for k, lv, pats in KIND_RE:
            if any(p.search(raw) for p in pats):
                kind, level = k, lv
                break
        if per_kind.get(kind, 0) >= 2:
            continue
        per_kind[kind] = per_kind.get(kind, 0) + 1
        locks.append({"kind": kind, "level": level, "quote": shorten(raw, 260)})
        if len(locks) >= limit:
            break
    return locks


ARROW_SPLIT_RE = re.compile(r"\s*(?:→|->|=>|⟶|–>)\s*")
LABEL_PREFIX_RE = re.compile(r"^[^:]{3,70}:\s*")
DEFAULT_STEPS = [
    "Registo no inbox e pesquisa de duplicados",
    "Plano de investigação e hipótese falseável",
    "Recolha de evidência e fontes primárias",
    "Pacote de evidência e crítica independente",
    "Decisão de tese pelo Sponsor",
    "Desenho do conceito e do MVP",
]


URL_RE = re.compile(r"https?://\S+")


def clean_step(text: str) -> str:
    s = strip_md(text)
    s = URL_RE.sub("", s)                          # URLs nao cabem num cartel de passo
    s = re.sub(r"^#{1,6}\s*", "", s)               # '## Scope' vazado do markdown
    s = re.sub(r"\([^)]{24,}\)", "", s)            # parenteses longos nao cabem num cartel
    s = re.sub(r"\s+", " ", s).strip(" .;:,-–")
    return s


def list_items(text: str, ordered: bool) -> list:
    pat = re.compile(r"^\s{0,3}(\d+[.)])\s+(.+)$", re.M) if ordered else re.compile(r"^\s{0,3}[-*+]\s+(.+)$", re.M)
    return [clean_step(m) for m in (m.group(2) if ordered else m.group(1) for m in pat.finditer(text))]


CONSTRAINT_STEP_RE = re.compile(r"^(?:no|nenhum|n[aã]o|sem)\b[^.]{0,120}(?:autoriz|aprov|valid|criad|permit|public|activ|ativar|authorized|approved|allowed|created)", re.I)


def partition_steps(steps: list) -> tuple:
    """Separa accoes de frases-de-trava ('No venture recognition...'): as travas nao sao passos,
    mas sao mantidas se sobrar plano demasiado curto sem elas."""
    actions = [s for s in steps if not CONSTRAINT_STEP_RE.match(s)]
    return (actions, steps) if len(actions) >= 3 else (steps, steps)


def extract_steps(sections: list, next_action: str) -> list:
    """1) cadeia com setas  2) lista numerada / bullets numa seccao de plano  3) frases do next action
       4) plano generico do ciclo de vida. Cada passo = {label curto, detail}."""
    steps, best = [], None
    for sec in sections:
        for line in sec["text"].splitlines():
            s = line.strip()
            if s.startswith(("|", "```", ">")) or len(s) > 900:
                continue
            if s.count("→") >= 2 and (best is None or s.count("→") > best.count("→")):
                best = s
    if best:
        head, *tail = ARROW_SPLIT_RE.split(strip_md(best))
        parts = [clean_step(LABEL_PREFIX_RE.sub("", head, count=1))] + [clean_step(p) for p in tail]
        parts = [p for p in parts if len(p) >= 3]
        if len(parts) >= 3:
            if len(parts) > 3 and parts[-1].lower() == parts[0].lower():
                parts.pop()
            steps = parts

    if not steps:
        cands = [s for s in sections if PLAN_RE.search(s["title"])]
        cands.sort(key=lambda s: (-len(PLAN_RE.findall(s["title"])),))
        for ordered in (True, False):
            for sec in cands:
                items = [i for i in list_items(sec["text"], ordered) if len(i) >= 8]
                if len(items) >= 3:
                    steps = items
                    break
            if steps:
                break

    if not steps and next_action:
        clauses = []
        for sent in sentences(next_action):
            clauses.extend(c.strip() for c in re.split(r";\s*", sent) if c.strip())
        steps = [c for c in (clean_step(c) for c in clauses) if len(c) >= 14]
        if len(steps) < 2:
            steps = []          # uma unica frase generica nao e um plano: usar o ciclo de vida

    if steps:
        non_url = [s for s in steps if "http" not in s]
        if len(non_url) >= 3:
            steps = non_url
        steps, _ = partition_steps(steps)
    if not steps:
        steps = list(DEFAULT_STEPS)

    seen, uniq = set(), []
    for s in steps:
        key = s.lower()[:40]
        if key not in seen:
            seen.add(key)
            uniq.append(s)
    out = []
    for s in uniq[:8]:
        label = shorten(clean_step(s), 58)
        out.append({"label": label[0].upper() + label[1:] if label else label, "detail": shorten(s, 240)})
    return out


# ---------------------------------------------------------------------------
# Camada de memoria (Atlas-Cortex)
# ---------------------------------------------------------------------------
RULE_TAGS = [
    ("secrets", r"token|secret|credential"),
    ("access", r"grant|\bacl\b|identity|read[- ]only|least[- ]privilege|allowlist|\bscope"),
    ("sources", r"\bsource|repositor|allowlist|markdown|dossier|import"),
    ("sync", r"\bsync|reconcil|stale|freshness|derived|restart|\bindex"),
    ("infra", r"pglite|\bhost\b|tunnel|\bdns\b|loopback|backup|rollback|\baws\b|\bec2\b|instance"),
    ("evidence", r"invent|citation|forecast|evidence|observed|claimed|inferred|unknown|falsif"),
    ("approval", r"human|approv|authoriz|reserved|sponsor|blocker"),
    ("agents", r"routine|autonomous|side effect|\bagent|install code|delete|archive|task database"),
    ("quality", r"reviewer|\bgate|audit|validator|duplicate|hygiene"),
]


def rule_tags(text: str) -> list:
    return [tag for tag, pat in RULE_TAGS if re.search(pat, text, re.I)]


def make_rule(counter: list, source: str, section: str, text: str) -> dict:
    counter[0] += 1
    return {
        "id": "R%02d" % counter[0],
        "source": source,
        "section": section,
        "text": shorten(text, 300),
        "tags": rule_tags(text),
    }


def parse_gbrain(text: str):
    """Status + sources + uma regra por passo numerado do 'P0 host operator' + frases do contrato."""
    status, sources, rules, counter = "", [], [], [0]
    for sec in split_sections(text):
        title = sec["title"].lower()
        block = re.sub(r"```.*?```", " ", sec["text"], flags=re.S)      # o bloco bash e exemplo, nao regra
        if title.startswith("p0 host operator"):
            parts = re.split(r"(?m)^\s*(\d+)\.\s+", block)              # [pre, '1', item1, '2', item2, ...]
            for i in range(1, len(parts) - 1, 2):
                sents = [s for s in sentences(strip_md(parts[i + 1]), hard_only=True) if len(s) >= 25]
                if not sents:
                    continue
                rule_text = sents[0]
                if len(rule_text) < 80 and len(sents) > 1:
                    rule_text += " " + sents[1]
                rule = make_rule(counter, "GBRAIN.md", "P0 host operator", rule_text)
                rule["step"] = int(parts[i])
                rules.append(rule)
            am = re.search(r"\*\*Acceptance receipt:\*\*\s*(.+)", block)
            if am:
                rules.append(make_rule(counter, "GBRAIN.md", "Acceptance receipt", am.group(1)))
            continue
        for para in re.split(r"\n\s*\n", block):
            para = para.strip()
            if not para:
                continue
            if para.startswith("**Status:**"):
                status = shorten(strip_md(para), 260)
                for s in sentences(strip_md(para), hard_only=True)[1:]:
                    rules.append(make_rule(counter, "GBRAIN.md", "Status", s))
                continue
            if title.startswith("target sources"):
                for line in para.splitlines():
                    m = re.match(r"^\s*-\s+([a-z0-9\-]+):\s*(.+)$", line)
                    if m:
                        sources.append({"id": m.group(1), "text": shorten(strip_md(m.group(2)), 240)})
                continue
            for s in sentences(strip_md(para), hard_only=True):
                if len(s) >= 25:
                    rules.append(make_rule(counter, "GBRAIN.md", "Contract" if not title else sec["title"], s))
    return status, sources, rules


def parse_operating_model(text: str):
    rules, counter = [], [0]
    for sec in split_sections(text):
        for para in re.split(r"\n\s*\n", sec["text"]):
            m = re.match(r"^\*\*([^*]+):\*\*\s*(.*)", para.strip(), re.S)
            label = m.group(1) if m else (sec["title"] or "Operating model")
            body = m.group(2) if m else para
            for s in sentences(strip_md(body), hard_only=True):
                if len(s) >= 25:
                    rules.append(make_rule(counter, "OPERATING-MODEL.md", label, s))
    return rules


def parse_lifecycle(text: str):
    rows, route = [], []
    for line in text.splitlines():
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 3 and re.match(r"^[a-z_]+$", cells[0]):
            rows.append({
                "status": cells[0], "exit": strip_md(cells[1]), "authority": strip_md(cells[2]),
                "human": "human" in cells[2].lower(),
            })
    m = re.search(r"Normal route:\s*([a-z_]+?(?:\s*→\s*[a-z_]+?)+)\.", text)
    if m:
        route = [x.strip() for x in re.split(r"\s*→\s*", m.group(1))]
    return rows, route


def parse_autonomy(dossiers: dict):
    """Escada A0-A3 real, lida da seccao 'Autonomy boundaries' do dossie que a define."""
    for rec_id, text in sorted(dossiers.items()):
        for sec in split_sections(text):
            if not re.search(r"autonomy boundaries|autonom", sec["title"], re.I):
                continue
            plain = strip_md(cut_details(sec["text"]))
            m = re.search(r"A0[–-]A3 for ([a-z,\s]+? and [a-z\s]+)", plain)
            if not m:
                continue
            parts = [p.strip() for p in re.split(r",|\s+and\s+", m.group(1)) if p.strip()]
            levels = {"A%d" % i: name for i, name in enumerate(parts[:4])}
            reserved = ""
            rm = re.search(r"((?:New|Reserved|Contracts|Signature)[^\n]*?require(?:s)? human approval\.)", plain)
            if rm:
                reserved = rm.group(1)
            return {
                "source": "initiatives/%s/dossier.md · %s" % (rec_id, sec["title"]),
                "levels": levels, "reserved": reserved,
                "notAuthorized": "A4/Scale" if re.search(r"A4", plain) else "",
            }
    return None


# ---------------------------------------------------------------------------
# Carregadores
# ---------------------------------------------------------------------------
def load_divisions(root: Path, warnings: list) -> list:
    data = json.loads(read_text(root / "divisions.json")[0])
    divs = data.get("divisions", {})
    out = []
    for i, (key, meta) in enumerate(divs.items()):
        if not (root / key).is_dir():
            warnings.append("divisao '%s' sem pasta" % key)
        out.append({
            "id": key, "label": meta.get("label", key), "icon": meta.get("icon", "Box"),
            "color": meta.get("color", "#94A3B8"), "order": i, "agentCount": 0,
            "keywords": DIVISION_KEYWORDS.get(key, []),
        })
    for key in DIVISION_KEYWORDS:
        if key not in divs:
            warnings.append("taxonomia: '%s' nao existe em divisions.json" % key)
    return out


def load_tools(root: Path) -> list:
    data = json.loads(read_text(root / "tools.json")[0])
    out = []
    for key, meta in data.get("tools", {}).items():
        out.append({
            "kebab": meta.get("kebab", key), "id": meta.get("id", key), "label": meta.get("label", key),
            "short": meta.get("short") or meta.get("label", key)[:3], "accent": meta.get("accent", "#94A3B8"),
            "icon": meta.get("icon"), "order": meta.get("order", 99), "scope": meta.get("scope", {}),
            "installKind": meta.get("installKind"), "format": meta.get("format"),
            "agentsDir": (meta.get("detect") or {}).get("agentsDir"),
        })
    out.sort(key=lambda t: t["order"])
    return out


def load_runbooks(root: Path, warnings: list) -> list:
    data = json.loads(read_text(root / "strategy" / "runbooks.json")[0])
    out = []
    for rb in data.get("runbooks", []):
        roster = [{"group": g.get("group", ""), "activation": g.get("activation", ""), "agents": g.get("agents", [])}
                  for g in rb.get("roster", [])]
        out.append({
            "slug": rb.get("slug"), "title": rb.get("title"), "mode": rb.get("mode"), "duration": rb.get("duration"),
            "summary": rb.get("summary"), "doc": rb.get("doc"), "roster": roster,
            "keywords": RUNBOOK_KEYWORDS.get(rb.get("slug"), []),
        })
    return out


def load_agents(root: Path, divisions: list) -> tuple:
    fm_keys, agents, sop, by_slug = {}, [], {}, {}
    for div in divisions:
        base = root / div["id"]
        if not base.is_dir():
            continue
        for path in sorted(base.rglob("*.md")):
            text = read_text(path)[0]
            fm, body = split_frontmatter(text)
            if not fm.get("name"):
                continue                                   # nao e um agente com frontmatter
            slug = path.stem
            if slug in by_slug:
                raise SystemExit("[erro] slug de agente duplicado: %s" % slug)
            rel = path.relative_to(root).as_posix()
            soul, sop_text, sections = split_sop(body)
            vibe = fm.get("vibe") or fm.get("description", "")
            rec = {
                "slug": slug, "name": strip_md(fm.get("name", slug)), "division": div["id"],
                "description": strip_md(fm.get("description", "")),
                "emoji": fm.get("emoji", ""), "color": fm.get("color", ""), "vibe": strip_md(vibe),
                "tools": [t.strip() for t in re.split(r"[,.]\s*", fm.get("tools", "")) if t.strip()],
                "summary": first_paragraph(body) or strip_md(fm.get("description", "")),
                "highlights": mission_highlights(sections), "path": rel, "runbooks": [],
            }
            for k in fm:
                fm_keys[k] = fm_keys.get(k, 0) + 1
            agents.append(rec)
            by_slug[slug] = rec
            identity = "# %s %s\n%s" % (rec["emoji"], rec["name"], rec["vibe"])
            sop[slug] = {
                "path": rel, "identity": identity, "soul": soul,
                "sop": sop_text, "frontmatter": {k: fm[k] for k in ("name", "description", "color", "emoji", "vibe") if k in fm},
                "sections": [{"title": s["title"], "target": s["target"]} for s in sections],
            }
            div["agentCount"] += 1
    return agents, sop, by_slug, fm_keys


def load_memory(intel: Path, dossiers: dict, warnings: list) -> dict:
    docs = intel / "docs"
    gbrain = read_text(docs / "GBRAIN.md")[0]
    operating = read_text(docs / "OPERATING-MODEL.md")[0]
    lifecycle = read_text(docs / "LIFECYCLE.md")[0]
    status, sources, gbrain_rules = parse_gbrain(gbrain)
    op_rules = parse_operating_model(operating)
    rows, route = parse_lifecycle(lifecycle)
    schema_raw = read_text(intel / "schemas" / "record.schema.json")[0]
    schema = json.loads(schema_raw)
    props = schema.get("properties", {})
    enum = {}
    for name in ("kind", "status", "classification", "venture_stage"):
        if name in props and "enum" in props[name]:
            enum[name] = props[name]["enum"]
    tax = (props.get("taxonomy") or {}).get("properties") or {}
    enum["taxonomy"] = {k: v.get("items", {}).get("enum", []) for k, v in tax.items()}
    # regras do Chat-to-Blueprint: mesmas expressoes que o sync usa, para o parser offline
    lock_defs = {
        "strong": LOCK_STRONG, "weak": LOCK_WEAK, "reviewWord": [LOCK_REVIEW_WORD], "exclude": LOCK_EXCLUDE,
        "kinds": [{"kind": k, "level": lv, "patterns": pats} for k, lv, pats in LOCK_KINDS],
        "generic": {"kind": LOCK_GENERIC[0], "level": LOCK_GENERIC[1]}, "titles": LOCK_TITLES,
    }
    if not rows:
        warnings.append("LIFECYCLE.md: tabela de estados nao encontrada")
    if not gbrain_rules:
        warnings.append("GBRAIN.md: nenhuma regra extraida")
    return {
        "cortex": {
            "label": "ATLAS-CORTEX", "stores": ["gbrain", "Obsidian", "Supabase pgvector"],
            "status": status, "sources": sources,
        },
        "rules": gbrain_rules + op_rules,
        "lifecycle": {"rows": rows, "route": route},
        "autonomy": parse_autonomy(dossiers),
        "schema": enum,
        "locks": lock_defs,
    }


def load_initiatives(intel: Path, warnings: list) -> tuple:
    scenarios, dossiers, index = [], {}, {}
    base = intel / "initiatives"
    for folder in sorted(p for p in base.iterdir() if p.is_dir() and re.match(r"^AI-\d+$", p.name)):
        rec_path, dos_path = folder / "record.json", folder / "dossier.md"
        if not rec_path.is_file() or not dos_path.is_file():
            warnings.append("%s: faltam record.json e/ou dossier.md" % folder.name)
            continue
        try:
            rec = json.loads(read_text(rec_path)[0])
        except json.JSONDecodeError as exc:
            warnings.append("%s: record.json invalido (%s)" % (folder.name, exc))
            continue
        dossier = read_text(dos_path)[0]
        dossiers[folder.name] = dossier
        sections = split_sections(dossier)
        next_action = strip_md(rec.get("next_action", ""))
        steps = extract_steps(sections, next_action)
        index[folder.name] = len(scenarios)
        scenarios.append({
            "id": rec.get("id", folder.name), "source": "initiative", "title": strip_md(rec.get("title", folder.name)),
            "kind": rec.get("kind"), "status": rec.get("status"), "ventureStage": rec.get("venture_stage"),
            "owner": rec.get("owner", ""), "classification": rec.get("classification"),
            "summary": strip_md(rec.get("summary", "")), "thesis": strip_md(rec.get("thesis", "")),
            "problem": strip_md("%s %s" % (rec.get("summary", ""), rec.get("thesis", ""))),
            "tags": rec.get("tags", []), "taxonomy": rec.get("taxonomy", {}), "priority": rec.get("priority", {}),
            "nextAction": next_action, "nextReview": rec.get("next_review"), "updatedAt": rec.get("updated_at"),
            "relations": [{"type": r.get("type"), "target": r.get("target"), "reason": r.get("reason", "")}
                          for r in rec.get("relations", [])],
            "decisions": [{"from": d.get("from"), "to": d.get("to"), "date": d.get("date"),
                           "actor": d.get("actor"), "authority": d.get("authority")}
                          for d in rec.get("decisions", [])],
            "repoPath": "initiatives/%s" % folder.name, "linkedIssue": int(folder.name.split("-")[1]),
            "steps": steps, "humanLocks": extract_locks(dossier), "dossier": dossier,
        })
    return scenarios, dossiers, index


def issue_type(tags: list, title: str) -> str:
    low = [t.lower().strip() for t in tags]
    joined = " ".join(low)
    if "operations" in low:
        return "operations"
    if "pilot" in low:
        return "pilot"
    if "venture candidate" in low or "venture" in low:
        return "venture"
    if "extension" in joined or "capability extension" in title.lower():
        return "extension"
    return "discovery"


def issue_title_clean(title: str) -> tuple:
    tags = re.findall(r"\[([^\]]+)\]", title)
    clean = strip_md(re.sub(r"^\s*(?:\[[^\]]+\]\s*)+", "", title)).strip(" -–—")
    return tags, clean


def parse_classification(text: str):
    fields, notes = {}, []
    text = cut_details(text).replace("**", "")
    for line in TAG_RE.sub(" ", text).splitlines():
        line = LIST_PREFIX_RE.sub("", line).strip(" .")
        if not line:
            continue
        for part in re.split(r";\s*|\s{2,}", line):
            part = part.strip(" .")
            if not part:
                continue
            m = re.match(r"^([A-Za-z_][A-Za-z_ \-]{1,40}?)\s*[:=]\s*(.+)$", part)
            if m:
                fields[m.group(1).strip().lower().replace(" ", "_")] = strip_md(m.group(2))
            else:
                notes.append(strip_md(part))
    return fields, notes


def load_issues(intel: Path, initiative_index: dict, warnings: list) -> tuple:
    path = intel / "issues-export.json"
    text, codec = read_text(path)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise SystemExit("[erro] issues-export.json nao e JSON valido depois de decodificar (%s): %s" % (codec, exc))
    if not isinstance(data, list):
        raise SystemExit("[erro] issues-export.json deveria ser uma lista de issues")
    scenarios, repaired, total = [], 0, 0
    for it in data:
        if not isinstance(it, dict) or "number" not in it:
            warnings.append("issue sem numero: ignorada")
            continue
        number = int(it["number"])
        fields = ("title", "body", "state", "url")
        vals = {}
        for key in fields:
            val = it.get(key) or ""
            if isinstance(val, str):
                total += 1
                fixed = repair_mojibake(val)
                repaired += fixed != val
                vals[key] = fixed
        for lab in (it.get("labels") or []):
            if isinstance(lab, dict) and isinstance(lab.get("name"), str):
                total += 1
                fixed = repair_mojibake(lab["name"])
                repaired += fixed != lab["name"]
                lab["name"] = fixed
        title = vals["title"]
        tags, clean_title = issue_title_clean(title)
        body = vals["body"]
        sections = split_sections(body)
        problem = ""
        for sec in sections:
            if sec["level"] <= 3 and PROBLEM_RE.search(sec["title"]):
                problem = strip_md(cut_details(sec["text"]))
                break
        if not problem:
            for para in re.split(r"\n\s*\n", body):
                p = strip_md(para)
                if p and not META_LINE_RE.match(p) and not p.startswith("http") and len(p) >= 40:
                    problem = p
                    break
        classification, notes = parse_classification(pick_section(sections, CLASSIFY_RE))
        next_action = strip_md(cut_details(pick_section(sections, NEXT_RE)))
        if not next_action:
            # ultimo paragrafo util (nao-metadados: 'Scope: ...', 'Batch 02: ...', 'Status inbox...')
            paras = [strip_md(cut_details(p)) for p in re.split(r"\n\s*\n", body)]
            paras = [p for p in paras
                     if p and len(p) >= 30 and not META_LINE_RE.match(p) and not p.startswith("http")]
            next_action = re.sub(r"^#{1,6}\s*", "", paras[-1]) if paras else ""
        next_action = next_action[:700]
        review = ""
        rm = REVIEW_DATE_RE.search(pick_section(sections, NEXT_RE) + " " + next_action)
        if rm:
            review = rm.group(1)
        steps = extract_steps(sections, next_action)
        linked = "AI-%06d" % number if ("AI-%06d" % number) in initiative_index else None
        itype = issue_type(tags, clean_title)
        kind = classification.get("kind") or ("operations" if itype == "operations" else "discovery")
        label_names = [lab.get("name") for lab in (it.get("labels") or []) if isinstance(lab, dict) and lab.get("name")]
        scenarios.append({
            "id": "ISSUE-%03d" % number, "source": "issue", "number": number,
            "title": clean_title or strip_md(title), "rawTitle": strip_md(title), "titleTags": tags,
            "type": issue_type(tags, clean_title), "state": vals["state"], "labels": label_names,
            "url": vals["url"], "createdAt": it.get("createdAt"), "updatedAt": it.get("updatedAt"),
            "problem": shorten(problem, 1100), "classification": classification, "classificationNotes": notes[:8],
            "nextAction": shorten(next_action, 700), "reviewDate": review,
            "kind": kind, "status": classification.get("status"),
            "tags": sorted(set([t.lower() for t in tags] + label_names + [x.lower() for x in re.findall(r"[a-z]{5,}", clean_title)])),
            "summary": shorten(problem, 280), "steps": steps, "humanLocks": extract_locks(body),
            "linkedRecord": linked, "body": body,
        })
    return scenarios, codec, repaired, total


def pick_section(sections: list, pattern) -> str:
    for sec in sections:
        if sec["level"] <= 3 and pattern.search(sec["title"]):
            return sec["text"]
    return ""


# ---------------------------------------------------------------------------
# Montagem, validacao e escrita
# ---------------------------------------------------------------------------
def validate_bundle(bundle: dict) -> None:
    errors = []
    div_ids = {d["id"] for d in bundle["divisions"]}
    for a in bundle["agents"]:
        if a["division"] not in div_ids:
            errors.append("agente %s aponta para divisao inexistente" % a["slug"])
        for kw in ("name", "description"):
            if not a[kw]:
                errors.append("agente %s sem %s" % (a["slug"], kw))
    slugs = {a["slug"] for a in bundle["agents"]}
    for rb in bundle["runbooks"]:
        for group in rb["roster"]:
            for slug in group["agents"]:
                if slug not in slugs:
                    warnings.append("runbook %s: slug '%s' nao resolve" % (rb["slug"], slug))
    for d in bundle["divisions"]:
        for kw in d["keywords"]:
            try:
                re.compile(kw)
            except re.error as exc:
                errors.append("taxonomia %s: regex invalida '%s' (%s)" % (d["id"], kw, exc))
    for s in bundle["scenarios"]:
        if not s.get("title") or not s.get("steps"):
            errors.append("cenario %s sem titulo ou sem passos" % s["id"])
    for name in ("strong", "weak", "reviewWord", "exclude"):
        for pat in bundle["memory"]["locks"][name]:
            try:
                re.compile(pat)
            except re.error as exc:
                errors.append("lock %s: regex invalida (%s)" % (name, exc))
    if not bundle["agents"]:
        errors.append("nenhum agente encontrado")
    if not bundle["scenarios"]:
        errors.append("nenhum cenario encontrado")
    if errors:
        raise SystemExit("[erro] bundle invalido:\n  - " + "\n  - ".join(errors))


def build(workspace: Path) -> int:
    agents_os = workspace / "Atlas-Agents-OS"
    intel = workspace / "Atlas-Intelligence"
    desk = workspace / "AtlasDesk-Suite"
    missing = [p.name for p in (agents_os, intel, desk) if not p.is_dir()]
    if missing:
        print("[erro] repos em falta em %s: %s" % (workspace, ", ".join(missing)))
        print("       usa --workspace <pasta> se os repos irmaos estiverem noutro sitio.")
        return 2

    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure") and not stream.isatty():
            stream.reconfigure(encoding="utf-8", errors="replace")   # Git Bash/IDE usam cp1252 em pipes

    warnings = []
    divisions = load_divisions(agents_os, warnings)
    tools = load_tools(agents_os)
    runbooks = load_runbooks(agents_os, warnings)
    agents, sop, by_slug, _ = load_agents(agents_os, divisions)
    for rb in runbooks:
        for group in rb["roster"]:
            for slug in group["agents"]:
                if slug in by_slug:
                    if rb["slug"] not in by_slug[slug]["runbooks"]:
                        by_slug[slug]["runbooks"].append(rb["slug"])
    initiatives, dossiers, index = load_initiatives(intel, warnings)
    issues, codec, repaired, total = load_issues(intel, index, warnings)
    memory = load_memory(intel, dossiers, warnings)

    bundle = {
        "meta": {
            "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "syncVersion": SYNC_VERSION,
            "sources": {
                "Atlas-Agents-OS": {"divisions": len(divisions), "agents": len(agents), "tools": len(tools), "runbooks": len(runbooks)},
                "Atlas-Intelligence": {
                    "initiatives": len(initiatives), "issues": len(issues),
                    "issuesEncoding": codec, "mojibakeRepaired": repaired, "issueFields": total,
                    "memoryRules": len(memory["rules"]),
                },
                "AtlasDesk-Suite": {"atlasMark": "public/assets/atlas-mark.svg"},
            },
            "warnings": warnings,
        },
        "assets": {
            "mark": "assets/atlas-mark.svg", "sop": "data/atlas-sop.json", "tubes": "vendor/tubes1.min.js",
            "fonts": "vendor/fonts/fonts.css",
        },
        "divisions": divisions,
        "tools": tools,
        "runbooks": runbooks,
        "agents": agents,
        "memory": memory,
        "scenarios": initiatives + sorted(issues, key=lambda s: -s["number"]),
    }
    validate_bundle(bundle)

    out = STUDIO / "public"
    (out / "data").mkdir(parents=True, exist_ok=True)
    (out / "assets").mkdir(parents=True, exist_ok=True)
    src_svg = desk / "gateway" / "assets" / "atlas-mark.svg"
    dst_svg = out / "assets" / "atlas-mark.svg"
    shutil.copyfile(src_svg, dst_svg)
    if src_svg.read_bytes() != dst_svg.read_bytes():
        raise SystemExit("[erro] atlas-mark.svg copiado difere do original")
    (out / "data" / "atlas-bundle.json").write_text(
        json.dumps(bundle, ensure_ascii=False, indent=2), encoding="utf-8")
    (out / "data" / "atlas-sop.json").write_text(
        json.dumps({"generatedAt": bundle["meta"]["generatedAt"], "agents": sop},
                   ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # relatorio
    print("sync-atlas-data.py · %s" % bundle["meta"]["generatedAt"])
    print("  AtlasDesk-Suite    atlas-mark.svg copiado (%d B)" % dst_svg.stat().st_size)
    print("  Atlas-Agents-OS    %d divisoes · %d agentes · %d ferramentas · %d runbooks" % (
        len(divisions), len(agents), len(tools), len(runbooks)))
    print("  Atlas-Intelligence %d iniciativas · %d issues (codec %s, %d/%d campos com mojibake reparado)" % (
        len(initiatives), len(issues), codec, repaired, total))
    for w in warnings:
        print("  [aviso] %s" % w)
    for name in ("atlas-bundle.json", "atlas-sop.json"):
        size = (out / "data" / name).stat().st_size
        print("  -> public/data/%s  (%.1f KB)" % (name, size / 1024))
    print("[ok] bundle gerado e validado")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Sincroniza os dados dos repos Atlas para o Blueprint Studio.")
    parser.add_argument("--workspace", type=Path, default=STUDIO.parent,
                        help="pasta que contem os 3 repos irmaos (por defeito: a pasta acima do estúdio)")
    args = parser.parse_args(argv)
    return build(args.workspace.resolve())


if __name__ == "__main__":
    sys.exit(main())
