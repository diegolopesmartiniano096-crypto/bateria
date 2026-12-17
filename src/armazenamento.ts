// Preferências salvas no aparelho (localStorage).
import type { ModoClique } from './audio/motor';

export interface Som {
  metronomo: boolean;
  bateria: boolean;
}

export interface Preferencias {
  modo: ModoClique;
  someCom: number;
  someSem: number;
  /** ms: positivo atrasa a imagem, negativo adianta */
  ajusteMs: number;
  misturar: boolean;
  /** sons ligados durante o exercício */
  somExercicio: Som;
  /** sons ligados durante o exemplo */
  somExemplo: Som;
  bpm: Record<string, number>;
  /** BPM das músicas, quando a tablatura gerada traz um BPM medido */
  bpmMusica?: Record<string, number>;
  categoria: string | null;
  /** subir o BPM sozinho durante o exercício */
  subirLigado: boolean;
  subirPasso: number;
  subirCada: number;
}

const CHAVE = 'bateria.preferencias.v1';

const PADRAO: Preferencias = {
  modo: 'todos',
  someCom: 3,
  someSem: 1,
  ajusteMs: 0,
  misturar: false,
  somExercicio: { metronomo: true, bateria: false },
  somExemplo: { metronomo: true, bateria: true },
  bpm: {},
  categoria: null,
  subirLigado: false,
  subirPasso: 2,
  subirCada: 4,
};

export function carregarPreferencias(): Preferencias {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (!bruto) return structuredClone(PADRAO);
    return { ...structuredClone(PADRAO), ...JSON.parse(bruto) };
  } catch {
    return structuredClone(PADRAO);
  }
}

export function salvarPreferencias(p: Preferencias) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(p));
  } catch {
    /* sem espaço ou modo privado: segue sem salvar */
  }
}
