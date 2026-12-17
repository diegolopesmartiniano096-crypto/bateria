// Plano da semana (do briefing): aquecimento + tema do dia + música do dia.

export interface Bloco {
  titulo: string;
  detalhe: string;
  minutos: number;
  /** exercício a abrir (id) */
  exercicio?: string;
  /** música a abrir (nome) */
  musica?: string;
}

const AQUECIMENTO: Bloco = {
  titulo: 'Aquecimento',
  detalhe: 'Toque simples devagar, mãos soltas. Depois toque duplo.',
  minutos: 5,
  exercicio: 'toque-simples',
};

// 0 = domingo
const DIAS: { tema: string; blocos: Bloco[] }[] = [
  { tema: 'Dia livre', blocos: [] },
  {
    tema: 'Ghost notes',
    blocos: [
      { titulo: 'Ghost notes', detalhe: 'Ghost bem fraca, acento forte no 2 e no 4.', minutos: 10, exercicio: 'ghost-notes' },
      { titulo: 'Funk em semicolcheias', detalhe: 'Ghost notes dentro de um groove.', minutos: 5, exercicio: 'funk-16' },
      { titulo: 'Give It Away', detalhe: 'Toque junto com a música.', minutos: 10, musica: 'Give It Away' },
    ],
  },
  {
    tema: 'Bumbo',
    blocos: [
      { titulo: 'Bumbo no "a" do 1', detalhe: 'Duas batidas seguidas com um pé: a segunda tão forte quanto a primeira.', minutos: 10, exercicio: 'bumbo-2' },
      { titulo: 'Bumbo antecipando o 3', detalhe: 'Bumbo no "a" do 2.', minutos: 5, exercicio: 'bumbo-3' },
      { titulo: 'Dani California', detalhe: 'Toque junto com a música.', minutos: 10, musica: 'Dani California' },
    ],
  },
  {
    tema: 'Pé esquerdo',
    blocos: [
      { titulo: 'Pé esquerdo nos 4 tempos', detalhe: 'Chimbal com o pé em todos os tempos, sem travar o resto.', minutos: 10, exercicio: 'pe-esquerdo-b' },
      { titulo: 'Pé esquerdo no "+"', detalhe: 'Contratempo com o pé: o mais difícil de segurar.', minutos: 5, exercicio: 'pe-esquerdo-c' },
      { titulo: 'Blame It on the Boogie', detalhe: 'Toque junto com a música.', minutos: 10, musica: 'Blame It on the Boogie' },
    ],
  },
  {
    tema: 'Viradas',
    blocos: [
      { titulo: 'Virada básica', detalhe: 'Volte sempre com prato e bumbo no 1.', minutos: 5, exercicio: 'virada-basica' },
      { titulo: 'Virada linear', detalhe: 'Uma peça de cada vez, sem notas juntas.', minutos: 5, exercicio: 'virada-linear' },
      { titulo: 'Viradas sorteadas', detalhe: 'Uma virada nova a cada 4 compassos.', minutos: 5, exercicio: 'viradas-sorteadas' },
      { titulo: "Sweet Child O' Mine", detalhe: 'Toque junto com a música.', minutos: 10, musica: "Sweet Child O' Mine" },
    ],
  },
  {
    tema: 'Variações de ritmo',
    blocos: [
      { titulo: 'Half-time', detalhe: 'O mesmo andamento, sensação na metade.', minutos: 5, exercicio: 'half-time' },
      { titulo: 'Shuffle', detalhe: 'Balanço em tercina.', minutos: 5, exercicio: 'shuffle' },
      { titulo: 'Um ritmo brasileiro', detalhe: 'Samba, bossa ou baião: escolha um.', minutos: 5, exercicio: 'baiao' },
      { titulo: 'Scar Tissue', detalhe: 'Toque junto com a música.', minutos: 10, musica: 'Scar Tissue' },
    ],
  },
  {
    tema: 'Criatividade',
    blocos: [
      { titulo: 'Viradas sorteadas', detalhe: 'Toque a virada sorteada e depois invente outra no lugar.', minutos: 10, exercicio: 'viradas-sorteadas' },
      { titulo: 'Pergunta e resposta', detalhe: 'O app pergunta, você responde.', minutos: 10, exercicio: 'pergunta-resposta' },
      { titulo: 'Improviso 4 + 4', detalhe: '4 compassos de groove, 4 livres.', minutos: 5, exercicio: 'improviso-4-4' },
    ],
  },
];

export const NOMES_DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export function planoDeHoje(d = new Date()): { dia: string; tema: string; blocos: Bloco[] } {
  const p = DIAS[d.getDay()];
  return { dia: NOMES_DIAS[d.getDay()], tema: p.tema, blocos: p.blocos.length ? [AQUECIMENTO, ...p.blocos] : [] };
}
