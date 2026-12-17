// Tablaturas de música geradas no PC (scripts/tablatura_de_audio.py) e importadas no app.
// Ficam só no aparelho (localStorage): não vão para o repositório público.
import type { Exercicio } from '../dados/tipos';

const CHAVE = 'bateria.musicas-importadas.v1';

export interface MusicaImportada {
  nome: string;
  artista: string;
  bpm: number;
  /** "musica inteira", "groove principal", etc. */
  exercicios: Exercicio[];
  importadaEm: string;
  /** de onde veio: arquivo de áudio usado na transcrição */
  origem?: string;
}

interface ArquivoTablatura {
  tipo: 'tablatura-musica';
  versao: number;
  musica: { nome: string; artista?: string; bpm: number; origem?: string };
  exercicios: Exercicio[];
}

export function listarImportadas(): MusicaImportada[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '[]');
  } catch {
    return [];
  }
}

function salvar(lista: MusicaImportada[]) {
  localStorage.setItem(CHAVE, JSON.stringify(lista));
}

export function chaveMusica(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Lê o .json gerado no PC e guarda. Devolve a música importada. */
export async function importarArquivo(arquivo: File): Promise<MusicaImportada> {
  let dados: ArquivoTablatura;
  try {
    dados = JSON.parse(await arquivo.text());
  } catch {
    throw new Error('Esse arquivo não é um JSON válido.');
  }
  if (dados?.tipo !== 'tablatura-musica' || !Array.isArray(dados.exercicios) || !dados.exercicios.length) {
    throw new Error('Esse arquivo não é uma tablatura gerada pelo script do PC.');
  }
  const m: MusicaImportada = {
    nome: dados.musica.nome,
    artista: dados.musica.artista ?? '',
    bpm: dados.musica.bpm,
    origem: dados.musica.origem,
    importadaEm: new Date().toISOString(),
    exercicios: dados.exercicios.map((e, i) => ({
      ...e,
      id: `musica-${chaveMusica(dados.musica.nome).replace(/ /g, '-')}-${i}`,
      categoria: dados.musica.nome,
    })),
  };
  const lista = listarImportadas().filter((x) => chaveMusica(x.nome) !== chaveMusica(m.nome));
  lista.push(m);
  salvar(lista);
  return m;
}

export function removerImportada(nome: string) {
  salvar(listarImportadas().filter((x) => chaveMusica(x.nome) !== chaveMusica(nome)));
}

export function tablaturaDe(nome: string): MusicaImportada | undefined {
  return listarImportadas().find((x) => chaveMusica(x.nome) === chaveMusica(nome));
}
