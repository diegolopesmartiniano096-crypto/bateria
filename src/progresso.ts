// Histórico de treino, recordes, dias seguidos, meta da semana e músicas treinadas.
// Tudo fica só no aparelho (localStorage).

const CHAVE = 'bateria.progresso.v1';

export interface Sessao {
  /** dia local, AAAA-MM-DD */
  dia: string;
  id: string;
  nome: string;
  seg: number;
  bpm: number;
}

interface Dados {
  sessoes: Sessao[];
  recordes: Record<string, { bpm: number; dia: string }>;
  metaMin: number;
  /** músicas: último dia marcado como treinada */
  treinadas: Record<string, string>;
  anotacoes: Record<string, string>;
}

const PADRAO: Dados = { sessoes: [], recordes: {}, metaMin: 120, treinadas: {}, anotacoes: {} };

function ler(): Dados {
  try {
    return { ...structuredClone(PADRAO), ...JSON.parse(localStorage.getItem(CHAVE) || '{}') };
  } catch {
    return structuredClone(PADRAO);
  }
}
function gravar(d: Dados) {
  try {
    // guarda até 2000 sessões (anos de treino)
    if (d.sessoes.length > 2000) d.sessoes = d.sessoes.slice(-2000);
    localStorage.setItem(CHAVE, JSON.stringify(d));
  } catch {
    /* sem espaço: segue */
  }
}

export function diaLocal(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

function diasAtras(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return diaLocal(d);
}

export function registrarSessao(id: string, nome: string, seg: number, bpm: number) {
  if (seg < 10) return;
  const d = ler();
  d.sessoes.push({ dia: diaLocal(), id, nome, seg: Math.round(seg), bpm });
  gravar(d);
}

export function recorde(id: string): number | null {
  return ler().recordes[id]?.bpm ?? null;
}

/** devolve true se virou recorde novo */
export function marcarLimpo(id: string, bpm: number): boolean {
  const d = ler();
  const atual = d.recordes[id]?.bpm ?? 0;
  if (bpm <= atual) return false;
  d.recordes[id] = { bpm, dia: diaLocal() };
  gravar(d);
  return true;
}

export function minutosPorDia(dias = 7): { dia: string; min: number }[] {
  const s = ler().sessoes;
  return Array.from({ length: dias }, (_, i) => {
    const dia = diasAtras(dias - 1 - i);
    return { dia, min: s.filter((x) => x.dia === dia).reduce((a, x) => a + x.seg, 0) / 60 };
  });
}

/** minutos de hoje num exercício (ou em todos) */
export function minutosHoje(id?: string): number {
  const hoje = diaLocal();
  return ler().sessoes.filter((x) => x.dia === hoje && (!id || x.id === id)).reduce((a, x) => a + x.seg, 0) / 60;
}

/** minutos desde segunda-feira */
export function minutosSemana(): number {
  const hoje = new Date();
  const desdeSegunda = (hoje.getDay() + 6) % 7;
  const inicio = diasAtras(desdeSegunda);
  return ler().sessoes.filter((x) => x.dia >= inicio).reduce((a, x) => a + x.seg, 0) / 60;
}

/** dias seguidos com treino (conta hoje se já treinou, senão começa de ontem) */
export function diasSeguidos(): number {
  const d = ler();
  const dias = new Set(d.sessoes.map((x) => x.dia));
  for (const [, dia] of Object.entries(d.treinadas)) dias.add(dia);
  let n = 0;
  let i = dias.has(diaLocal()) ? 0 : 1;
  while (dias.has(diasAtras(i))) {
    n++;
    i++;
  }
  return n;
}

export function ultimasSessoes(n = 5): Sessao[] {
  return ler().sessoes.slice(-n).reverse();
}

export function recordes(): { id: string; bpm: number; dia: string }[] {
  return Object.entries(ler().recordes)
    .map(([id, r]) => ({ id, ...r }))
    .sort((a, b) => (a.dia < b.dia ? 1 : -1));
}

export function metaSemana(): number {
  return ler().metaMin;
}
export function definirMeta(min: number) {
  const d = ler();
  d.metaMin = Math.max(15, Math.min(1200, Math.round(min)));
  gravar(d);
}

// ---- músicas

export function treinadaEm(chave: string): string | null {
  return ler().treinadas[chave] ?? null;
}
export function alternarTreinadaHoje(chave: string): boolean {
  const d = ler();
  if (d.treinadas[chave] === diaLocal()) delete d.treinadas[chave];
  else d.treinadas[chave] = diaLocal();
  gravar(d);
  return d.treinadas[chave] === diaLocal();
}
export function anotacao(chave: string): string {
  return ler().anotacoes[chave] ?? '';
}
export function salvarAnotacao(chave: string, texto: string) {
  const d = ler();
  if (texto.trim()) d.anotacoes[chave] = texto;
  else delete d.anotacoes[chave];
  gravar(d);
}

export function formatarDia(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${d}/${m}`;
}
