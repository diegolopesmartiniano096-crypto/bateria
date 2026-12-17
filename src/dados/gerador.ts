// Exercícios gerados na hora: viradas sorteadas e pergunta e resposta.
// Cada vez que você abre, sai uma sequência nova.
import type { Compasso, Exercicio, Peca } from './tipos';

const SORTE = Math.random;
const sortear = <T>(lista: T[]): T => lista[Math.floor(SORTE() * lista.length)];

const GROOVE: Compasso['notas'] = {
  chimbal: 'x - x - | x - x - | x - x - | x - x -',
  caixa: '- - - - | O - - - | - - - - | O - - -',
  bumbo: 'o - - - | - - - - | o - o - | - - - -',
};

/** junta 16 tokens em "a b c d | e f g h | ..." */
function linha(ts: string[]): string {
  const g: string[] = [];
  for (let i = 0; i < ts.length; i += 4) g.push(ts.slice(i, i + 4).join(' '));
  return g.join(' | ');
}

function tokensDe(l: string): string[] {
  return l.split(/\s+/).filter((t) => t && t !== '|');
}

const TAMBORES: Peca[] = ['caixa', 'tom1', 'tom2', 'surdo'];

/**
 * Virada nos últimos `tempos` tempos do compasso: as mãos descem da caixa para o surdo,
 * com pausas e bumbo de vez em quando. Mãos alternadas, começando pela direita.
 */
function compassoDeVirada(tempos: 1 | 2): Compasso {
  const notas: Record<string, string[]> = {
    chimbal: tokensDe(GROOVE.chimbal!),
    caixa: tokensDe(GROOVE.caixa!),
    bumbo: tokensDe(GROOVE.bumbo!),
    tom1: Array(16).fill('-'),
    tom2: Array(16).fill('-'),
    surdo: Array(16).fill('-'),
  };
  const maos = Array(16).fill('-');
  const inicio = 16 - tempos * 4;
  for (const p of ['chimbal', 'caixa', 'bumbo']) for (let i = inicio; i < 16; i++) notas[p][i] = '-';
  const total = 16 - inicio;
  let mao = 'D';
  for (let i = inicio; i < 16; i++) {
    const k = i - inicio;
    // descendo: começa na caixa/tom1 e termina no tom2/surdo
    const alvo = Math.min(3, Math.floor((k / total) * 4 + SORTE() * 1.2));
    const r = SORTE();
    if (r < 0.12 && k > 0) {
      notas.bumbo[i] = 'o'; // bumbo no meio da virada
      continue;
    }
    if (r < 0.22 && k % 2 === 1) continue; // pausa
    const peca = TAMBORES[alvo];
    notas[peca][i] = k % 4 === 0 ? 'O' : 'o';
    maos[i] = mao;
    mao = mao === 'D' ? 'E' : 'D';
  }
  const limpo: Compasso['notas'] = {};
  for (const [p, ts] of Object.entries(notas)) if (ts.some((t) => t !== '-')) limpo[p as Peca] = linha(ts);
  return { notas: limpo, maos: linha(maos) };
}

/** compasso que começa com prato + bumbo no 1 (a volta depois da virada) */
function compassoDeVolta(): Compasso {
  const chimbal = tokensDe(GROOVE.chimbal!);
  chimbal[0] = '-';
  const prato = Array(16).fill('-');
  prato[0] = 'X';
  return { notas: { ...GROOVE, chimbal: linha(chimbal), prato: linha(prato) } };
}

export function gerarViradas(): Exercicio {
  const compassos: Compasso[] = [];
  for (let ciclo = 0; ciclo < 8; ciclo++) {
    compassos.push(ciclo === 0 ? { notas: { ...GROOVE } } : compassoDeVolta());
    compassos.push({ notas: { ...GROOVE } }, { notas: { ...GROOVE } });
    compassos.push(compassoDeVirada(SORTE() < 0.5 ? 1 : 2));
  }
  // volta do fim para o começo também cai no prato
  compassos[0] = compassoDeVolta();
  return {
    id: 'viradas-sorteadas',
    nome: 'Viradas sorteadas',
    categoria: 'Criatividade',
    bpm: 70,
    gerado: 'viradas',
    descricao: '3 compassos de groove e 1 de virada, 8 viradas diferentes. Abra de novo para sortear outras.',
    compassos,
  };
}

/** Uma frase de 1 compasso para você responder no compasso seguinte. */
function frase(): Compasso {
  const pecas: Peca[] = ['caixa', 'tom1', 'tom2', 'surdo', 'bumbo'];
  const t: Record<string, string[]> = Object.fromEntries(pecas.map((p) => [p, Array(16).fill('-')]));
  const ritmo = sortear([
    [0, 2, 4, 6, 8, 10, 12, 14],
    [0, 3, 6, 8, 10, 12, 14],
    [0, 2, 3, 6, 8, 11, 12, 14],
    [0, 4, 6, 8, 9, 10, 12],
    [0, 1, 2, 4, 6, 8, 12, 13, 14],
  ]);
  for (const i of ritmo) {
    const p = i === 0 || SORTE() < 0.2 ? 'bumbo' : sortear(['caixa', 'caixa', 'tom1', 'tom2', 'surdo']);
    t[p][i] = i % 4 === 0 && p !== 'bumbo' ? 'O' : 'o';
  }
  const notas: Compasso['notas'] = {};
  for (const p of pecas) if (t[p].some((x) => x !== '-')) notas[p] = linha(t[p]);
  return { notas };
}

export function gerarPerguntaResposta(): Exercicio {
  const compassos: Compasso[] = [];
  for (let i = 0; i < 8; i++) compassos.push(frase(), { notas: {} });
  return {
    id: 'pergunta-resposta',
    nome: 'Pergunta e resposta',
    categoria: 'Criatividade',
    bpm: 70,
    gerado: 'pergunta',
    ouvirBateria: true,
    descricao: 'O app toca 1 compasso e você responde no seguinte, inventando. Não precisa copiar.',
    compassos,
  };
}

/** Improviso livre: 4 compassos de groove e 4 em branco para você criar. */
export function improvisoLivre(): Exercicio {
  return {
    id: 'improviso-4-4',
    nome: 'Improviso 4 + 4',
    categoria: 'Criatividade',
    bpm: 75,
    descricao: '4 compassos de groove, 4 compassos livres para você criar sobre o metrônomo.',
    compassos: [
      { notas: { ...GROOVE } },
      { notas: { ...GROOVE } },
      { notas: { ...GROOVE } },
      { notas: { ...GROOVE } },
      { notas: {} },
      { notas: {} },
      { notas: {} },
      { notas: {} },
    ],
  };
}
