// Preferências salvas no aparelho (localStorage).
import type { ModoClique } from './audio/motor';

export interface Preferencias {
  modo: ModoClique;
  someCom: number;
  someSem: number;
  /** ms: positivo atrasa a imagem, negativo adianta */
  ajusteMs: number;
  misturar: boolean;
  mudo: boolean;
  bpm: Record<string, number>;
  categoria: string | null;
}

const CHAVE = 'bateria.preferencias.v1';

const PADRAO: Preferencias = {
  modo: 'todos',
  someCom: 3,
  someSem: 1,
  ajusteMs: 0,
  misturar: false,
  mudo: false,
  bpm: {},
  categoria: null,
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
