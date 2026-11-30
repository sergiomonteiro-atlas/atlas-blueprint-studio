# ATLAS BLUEPRINT STUDIO — DESIGN SYSTEM

## 1. Estética & Atmosfera
- **Conceito:** Centro de Comando Cinematográfico Industrial (Ultra-Dark UI) inspirado em mapas operacionais agênticos de alta precisão.
- **Fundo Principal (Canvas):** `#06090E` com grelha subtil de pontos (`radial-gradient(#1E293B 1px, transparent 1px)`, `24px 24px`).
- **Superfícies (Cards & Drawers):** `#0E131B` (elevado: `#141B26`), `backdrop-filter: blur(12px)`, borda `1px solid rgba(148, 163, 184, 0.14)`.
- **Identidade:** Herdar o logótipo `atlas-mark.svg` e a linguagem de aço escovado de `AtlasDesk-Suite/gateway/styles/atlas-brushed-steel.css`.

## 2. Paleta Semântica (Modos de Simulação & Feixes de Luz)
- **AI-Native (Padrão):** Ciano Elétrico `#00F0FF` + Dourado Governança `#F59E0B` (pulsos rápidos, 1.2s, fluxo paralelo).
- **AI-First (Híbrido):** Âmbar `#FBBF24` + Cinza `#64748B` (pulsos médios, 2.8s, pausas de handoff manual).
- **Tradicional (Manual):** Vermelho Alerta `#EF4444` (pulsos lentos, 5s, ícones de gargalo nos conectores).
- **Aprovação Humana (A2/A3):** Verde Esmeralda `#10B981` (Aprovado) / Laranja `#F97316` (Pendente de Decisão).

## 3. Tipografia
- **Display / Títulos:** `Space Grotesk` ou `Inter` (Bold, tracking `-0.02em`, caixa alta para cabeçalhos de pilares `[ENGINEERING]`).
- **Dados / Logs / IDs:** `JetBrains Mono` (`11px` a `13px`, tabular-nums para métricas, horários e IDs como `AI-000003` ou `ISSUE #12`).

## 4. Conectores & Feixes de Luz (SVG)
- Todas as ligações entre `FUNDADOR ↔ ATLAS-CORTEX ↔ ORQUESTRADOR ↔ 8 PILARES` devem ser curvas Bézier em SVG (`stroke-width: 1.5px`, cor base `#1E293B`).
- Sobre cada curva, renderizar uma segunda camada `<path>` com `stroke-dasharray` animado (`@keyframes flowPulse`) + filtro `<feGaussianBlur stdDeviation="3">` para criar o efeito real de **feixe de luz** a percorrer a rede.
- Opcionalmente, usar `AtlasDesk-Suite/gateway/vendor/tubes1.min.js` com opacidade reduzida (`0.12`) no fundo do canvas.

## 5. Modos de Câmara (Estúdio de Conteúdo)
- **Modo 16:9 (YouTube / ATLAS ORIGINALS):** Vista panorâmica completa das 5 camadas.
- **Modo 9:16 (Reels / TikTok / AtlasClub):** Enquadramento vertical focado no fluxo `Cortex → Orquestrador → Departamento em Foco → Fila A2/A3`.
- **Pan & Zoom Suave:** Transições CSS `cubic-bezier(0.22, 1, 0.36, 1)` de `650ms` ao clicar num departamento para foco cinematográfico.