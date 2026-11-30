/* tubes-loader.js — carregamento preguiçoso do efeito WebGL de fundo (tubes do AtlasDesk).
   Mantido num módulo separado para o mapa arrancar antes de qualquer WebGL. */

import TubesCursor from '../../public/vendor/tubes1.min.js';

let active = null;

export function startTubes(canvas) {
  if (active) return;
  try {
    active = TubesCursor(canvas, {
      tubes: {
        colors: ['#1d4ed8', '#c8d0dc', '#d4af37'],
        lights: { intensity: 175, colors: ['#2563eb', '#e2e8f0', '#c9a227', '#38bdf8'] },
      },
    });
    window.addEventListener('beforeunload', () => { try { active?.dispose?.(); } catch { /* noop */ } });
  } catch (err) {
    console.warn('[AtlasStudio] WebGL tubes indisponível:', err);
  }
}
