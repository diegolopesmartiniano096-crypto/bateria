import {
  PECAS,
  TEMPOS_POR_COMPASSO,
  type ArquivoExercicios,
  type Compasso,
  type CompassoPronto,
  type Exercicio,
  type Intensidade,
  type Passo,
} from './tipos';

const arquivos = import.meta.glob<ArquivoExercicios>('./exercicios/*.json', { eager: true, import: 'default' });

export interface Categoria {
  nome: string;
  exercicios: Exercicio[];
}

export function carregarCategorias(): Categoria[] {
  return Object.values(arquivos)
    .sort((a, b) => a.ordem - b.ordem)
    .map((arq) => ({
      nome: arq.categoria,
      exercicios: arq.exercicios.map((e) => ({ ...e, categoria: arq.categoria })),
    }));
}

function tokens(linha: string): string[] {
  return linha.split(/\s+/).filter((t) => t && t !== '|');
}

function intensidade(t: string): Intensidade | null {
  if (t === '-' || t === '.') return null;
  if (t === 'g' || t === 'G') return 'ghost';
  return t === t.toUpperCase() ? 'acento' : 'normal';
}

const ROTULOS_4 = ['', 'e', '+', 'a'];
const ROTULOS_3 = ['', 't', 'l'];
const ROTULOS_2 = ['', '+'];

function rotulo(tempo: number, sub: number, divisoes: number): string {
  if (sub === 0) return String(tempo + 1);
  if (divisoes === 4) return ROTULOS_4[sub];
  if (divisoes === 3) return ROTULOS_3[sub];
  if (divisoes === 2) return ROTULOS_2[sub];
  return '·';
}

/** Converte um compasso escrito em texto para a lista de passos com posição em tempos. */
export function prepararCompasso(c: Compasso, idExercicio = ''): CompassoPronto {
  const grade = c.grade ?? Array(TEMPOS_POR_COMPASSO).fill(4);
  const total = grade.reduce((a, b) => a + b, 0);
  const passos: Passo[] = [];
  for (let tempo = 0; tempo < grade.length; tempo++) {
    for (let sub = 0; sub < grade[tempo]; sub++) {
      passos.push({ posicao: tempo + sub / grade[tempo], contagem: rotulo(tempo, sub, grade[tempo]), notas: [] });
    }
  }
  for (const peca of PECAS) {
    const linha = c.notas[peca];
    if (!linha) continue;
    const ts = tokens(linha);
    if (ts.length !== total) {
      console.warn(`[${idExercicio}] ${peca}: ${ts.length} notas, esperado ${total}`);
    }
    ts.slice(0, total).forEach((t, i) => {
      const int = intensidade(t);
      if (int) passos[i].notas.push({ peca, intensidade: int });
    });
  }
  if (c.maos) {
    tokens(c.maos).slice(0, total).forEach((t, i) => {
      if (t !== '-') passos[i].mao = t;
    });
  }
  return { passos, grade };
}

export function prepararExercicio(e: Exercicio): CompassoPronto[] {
  return e.compassos.map((c) => prepararCompasso(c, e.id));
}
