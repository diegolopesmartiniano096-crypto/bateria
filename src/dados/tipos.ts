// Formato dos arquivos de exercício (src/dados/exercicios/*.json)
//
// Cada linha de "notas" é uma peça, escrita como a grade do briefing:
//   "-"        silêncio
//   minúscula  toque normal (x, o, c...)
//   MAIÚSCULA  toque acentuado (X, O...)
//   "g"        ghost note (toque bem fraco)
//   "|"        só separa tempos, para facilitar a leitura (é ignorado)
// "grade" diz quantas notas cabem em cada tempo do compasso: [4,4,4,4] = semicolcheias.
// Tercina: 3 notas no tempo, ex.: [4,4,3,3].

export const PECAS = ['prato', 'ride', 'chimbal', 'caixa', 'tom1', 'tom2', 'surdo', 'bumbo', 'chimbalPe'] as const;
export type Peca = (typeof PECAS)[number];

export interface Compasso {
  grade?: number[];
  notas: Partial<Record<Peca, string>>;
  /** mãos (D/E), mesma grade das notas */
  maos?: string;
}

export interface Exercicio {
  id: string;
  nome: string;
  categoria: string;
  bpm: number;
  descricao?: string;
  compassos: Compasso[];
  /** liga o som da bateria ao abrir (ex.: pergunta e resposta) */
  ouvirBateria?: boolean;
  /** tablatura de música: início de cada compasso, em segundos, no áudio original */
  sincronia?: { inicios: number[] };
  /** gerado na hora (viradas sorteadas, pergunta e resposta) */
  gerado?: 'viradas' | 'pergunta';
}

export interface ArquivoExercicios {
  categoria: string;
  ordem: number;
  exercicios: Omit<Exercicio, 'categoria'>[];
}

export type Intensidade = 'acento' | 'normal' | 'ghost';

export interface Nota {
  peca: Peca;
  intensidade: Intensidade;
}

/** Um passo da grade já calculado: posição no compasso, em tempos (0 a 4) */
export interface Passo {
  posicao: number;
  /** rótulo da contagem: "1", "e", "+", "a" */
  contagem: string;
  notas: Nota[];
  mao?: string;
}

export interface CompassoPronto {
  passos: Passo[];
  grade: number[];
}

export const TEMPOS_POR_COMPASSO = 4;
