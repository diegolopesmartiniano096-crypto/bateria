// "Meus exercícios": grade para montar groove ou virada tocando nas casas.
// Cada toque numa casa troca: vazio → normal → acento → (caixa: ghost) → vazio.
import { PECAS, type Compasso, type Exercicio, type Peca } from '../dados/tipos';
import { CORES, NOMES } from '../tab/tablatura';

const CHAVE = 'bateria.meus.v1';
const PRATOS: Peca[] = ['prato', 'ride', 'chimbal', 'chimbalPe'];

export function listarMeus(): Exercicio[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '[]');
  } catch {
    return [];
  }
}
function salvarLista(l: Exercicio[]) {
  localStorage.setItem(CHAVE, JSON.stringify(l));
}

type Grade = Record<Peca, string[]>;

function vazio(): Grade {
  return Object.fromEntries(PECAS.map((p) => [p, Array(16).fill('-')])) as Grade;
}

function deCompasso(c: Compasso): Grade {
  const g = vazio();
  for (const p of PECAS) {
    const l = c.notas[p];
    if (!l) continue;
    const ts = l.split(/\s+/).filter((t) => t && t !== '|');
    if (ts.length === 16) g[p] = ts;
  }
  return g;
}

function paraCompasso(g: Grade): Compasso {
  const notas: Compasso['notas'] = {};
  for (const p of PECAS) {
    if (!g[p].some((t) => t !== '-')) continue;
    const grupos = [];
    for (let i = 0; i < 16; i += 4) grupos.push(g[p].slice(i, i + 4).join(' '));
    notas[p] = grupos.join(' | ');
  }
  return { notas };
}

function proximo(p: Peca, t: string): string {
  const base = PRATOS.includes(p) ? 'x' : 'o';
  const ciclo = p === 'caixa' ? ['-', base, base.toUpperCase(), 'g'] : ['-', base, base.toUpperCase()];
  return ciclo[(ciclo.indexOf(t) + 1) % ciclo.length] ?? '-';
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

interface Opcoes {
  avisar: (t: string) => void;
  /** depois de salvar: abre o exercício para tocar */
  aoSalvar: (e: Exercicio) => void;
  voltar: () => void;
}

export class Editor {
  private id = '';
  private grades: Grade[] = [vazio()];
  private atual = 0;
  private bpm = 70;

  constructor(private op: Opcoes) {
    $('#editor-voltar').onclick = () => op.voltar();
    $('#editor-salvar').onclick = () => this.salvar();
    $('#editor-apagar').onclick = () => this.apagar();
    $('#editor-mais').onclick = () => {
      if (this.grades.length >= 8) return;
      // novo compasso começa como cópia do atual: é o mais comum (groove + variação)
      this.grades.push(structuredClone(this.grades[this.atual]));
      this.atual = this.grades.length - 1;
      this.desenhar();
    };
    $('#editor-menos').onclick = () => {
      if (this.grades.length <= 1) return;
      this.grades.splice(this.atual, 1);
      this.atual = Math.max(0, this.atual - 1);
      this.desenhar();
    };
    $('#editor-limpar').onclick = () => {
      this.grades[this.atual] = vazio();
      this.desenhar();
    };
    document.querySelectorAll<HTMLElement>('[data-editor-bpm]').forEach(
      (b) =>
        (b.onclick = () => {
          this.bpm = Math.max(30, Math.min(220, this.bpm + Number(b.dataset.editorBpm)));
          this.desenhar();
        }),
    );
  }

  abrir(e?: Exercicio) {
    this.id = e?.id ?? `meu-${Date.now().toString(36)}`;
    this.grades = e ? e.compassos.map(deCompasso) : [deCompasso({ notas: { chimbal: 'x - x - | x - x - | x - x - | x - x -' } })];
    this.bpm = e?.bpm ?? 70;
    this.atual = 0;
    $<HTMLInputElement>('#editor-nome').value = e?.nome ?? '';
    $('#editor-apagar').hidden = !e;
    this.desenhar();
  }

  private desenhar() {
    $('#editor-bpm b').textContent = String(this.bpm);
    const abas = $('#editor-compassos');
    abas.replaceChildren(
      ...this.grades.map((_, i) => {
        const b = document.createElement('button');
        b.className = 'botao pilula' + (i === this.atual ? ' ativo' : '');
        b.textContent = String(i + 1);
        b.onclick = () => {
          this.atual = i;
          this.desenhar();
        };
        return b;
      }),
    );
    const g = this.grades[this.atual];
    const tabela = $('#editor-grade');
    const cab = document.createElement('div');
    cab.className = 'eg-linha eg-cabecalho';
    cab.append(document.createElement('span'));
    ['1', 'e', '+', 'a', '2', 'e', '+', 'a', '3', 'e', '+', 'a', '4', 'e', '+', 'a'].forEach((r, i) => {
      const s = document.createElement('span');
      s.textContent = r;
      if (i % 4 === 0) s.className = 'forte';
      cab.append(s);
    });
    tabela.replaceChildren(
      cab,
      ...PECAS.map((p) => {
        const l = document.createElement('div');
        l.className = 'eg-linha';
        const nome = document.createElement('span');
        nome.className = 'eg-nome';
        nome.innerHTML = `<i style="background:${CORES[p]}"></i>`;
        nome.append(NOMES[p]);
        l.append(nome);
        g[p].forEach((t, i) => {
          const c = document.createElement('button');
          c.className = 'eg-casa' + (i % 4 === 0 ? ' inicio-tempo' : '');
          c.style.setProperty('--cor', CORES[p]);
          this.pintar(c, p, t);
          c.onclick = () => {
            g[p][i] = proximo(p, g[p][i]);
            this.pintar(c, p, g[p][i]);
          };
          l.append(c);
        });
        return l;
      }),
    );
  }

  private pintar(c: HTMLElement, p: Peca, t: string) {
    c.dataset.estado = t === '-' ? '' : t === 'g' ? 'ghost' : t === t.toUpperCase() ? 'acento' : 'normal';
    c.textContent = t === '-' ? '' : PRATOS.includes(p) ? '×' : '';
    c.setAttribute('aria-label', `${NOMES[p]} ${c.dataset.estado || 'vazio'}`);
  }

  private salvar() {
    const nome = $<HTMLInputElement>('#editor-nome').value.trim() || 'Meu exercício';
    if (!this.grades.some((g) => PECAS.some((p) => g[p].some((t) => t !== '-')))) {
      this.op.avisar('Toque nas casas da grade para colocar notas.');
      return;
    }
    const e: Exercicio = {
      id: this.id,
      nome,
      categoria: 'Meus',
      bpm: this.bpm,
      descricao: `${this.grades.length} compasso${this.grades.length > 1 ? 's' : ''} montado${this.grades.length > 1 ? 's' : ''} por você.`,
      compassos: this.grades.map(paraCompasso),
    };
    const l = listarMeus().filter((x) => x.id !== e.id);
    l.push(e);
    salvarLista(l);
    this.op.avisar(`"${nome}" salvo em Meus.`);
    this.op.aoSalvar(e);
  }

  private apagar() {
    if (!confirm('Apagar este exercício?')) return;
    salvarLista(listarMeus().filter((x) => x.id !== this.id));
    this.op.voltar();
  }
}
