# PROVENIÊNCIA DOS ATIVOS DE TERCEIROS

Gerado por `scripts/fetch-vendor-assets.py` em 2026-11-30 05:00Z.
Tudo o que está em `public/vendor/` e `src/icons.js` vem daqui — nada é carregado da rede em runtime.

| Ficheiro | Origem | Versão | Licença | Bytes |
|---|---|---|---|---|
| `public/vendor/tailwind.js` | https://cdn.tailwindcss.com/3.4.16 | 3.4.16 | MIT | 451131 |
| `public/vendor/tubes1.min.js` | AtlasDesk-Suite/gateway/vendor/tubes1.min.js (copia byte-a-byte) | — | Three.js r181 (MIT) + efeito Tubes do AtlasDesk | 804903 |
| `public/vendor/fonts/space-grotesk-latin.woff2` | https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw.woff2 | — | SIL Open Font License 1.1 | 22288 |
| `public/vendor/fonts/jetbrains-mono-latin.woff2` | https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbV2o-flEEny0FZhsfKu5WU4xD7OwE.woff2 | — | SIL Open Font License 1.1 | 40404 |
| `src/icons.js` | https://unpkg.com/lucide-static@1.84.0/icons/ | 1.84.0 | ISC | 86 ícones |

## Notas

- **Tailwind Play CDN** é o mecanismo "zero build": compila as utility classes no browser. O ficheiro é o mesmo que o CDN serve, apenas servido localmente.
- **Fontes**: apenas o subconjunto `latin` (U+0000-00FF + U+20xx), que cobre todos os acentos do português e o símbolo €.
- **tubes1.min.js**: efeito WebGL de fundo referido no DESIGN-SYSTEM.md (opção `0.12` de opacidade). Carregado em lazy — nunca bloqueia o primeiro paint.
- Ícones pedidos mas inexistentes nesta versão (omitidos): github.
