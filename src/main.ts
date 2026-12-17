import './estilo.css';
import { registerSW } from 'virtual:pwa-register';
import { Motor, BPM_MAX, BPM_MIN, type ModoClique } from './audio/motor';
import { carregarCategorias, prepararExercicio, type Categoria } from './dados/exercicios';
import { PECAS, TEMPOS_POR_COMPASSO, type CompassoPronto, type Exercicio, type Peca } from './dados/tipos';
import { carregarPreferencias, salvarPreferencias } from './armazenamento';
import { Tablatura, CORES } from './tab/tablatura';
import { VistaBateria } from './kit/vistaBateria';
import { manterTelaAcesa, telaAcesaDisponivel } from './telaAcesa';

registerSW({ immediate: true });

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];

const prefs = carregarPreferencias();
const categorias: Categoria[] = carregarCategorias();
let categoriaAtual = categorias.find((c) => c.nome === prefs.categoria) ?? categorias[0];

const motor = new Motor({
  bpm: 70,
  modo: prefs.modo,
  someCom: prefs.someCom,
  someSem: prefs.someSem,
  metronomo: prefs.somExercicio.metronomo,
  bateria: prefs.somExercicio.bateria,
  misturar: prefs.misturar,
  fator: 1,
});
const tab = new Tablatura($<HTMLCanvasElement>('#tab'));
const kit = new VistaBateria($<HTMLCanvasElement>('#kit'));
type Vista = 'tab' | 'kit';
let vista: Vista = 'tab';
let velocidade = 1;

let exercicio: Exercicio | null = null;
let compassos: CompassoPronto[] = [];
let exemploLigado = false;

// ---------------------------------------------------------------- lista

function pecasDe(e: Exercicio): Peca[] {
  const usadas = new Set<Peca>();
  for (const c of e.compassos) for (const p of Object.keys(c.notas) as Peca[]) usadas.add(p);
  return PECAS.filter((p) => usadas.has(p));
}

function desenharLista() {
  const nav = $('#categorias');
  nav.replaceChildren(
    ...categorias.map((c) => {
      const b = document.createElement('button');
      b.className = 'botao categoria' + (c === categoriaAtual ? ' ativa' : '');
      if (c === categoriaAtual) {
        const s = document.createElement('span');
        s.className = 'selecao';
        s.textContent = c.nome;
        b.append(s);
      } else b.textContent = c.nome;
      b.onclick = () => {
        categoriaAtual = c;
        prefs.categoria = c.nome;
        salvarPreferencias(prefs);
        desenharLista();
      };
      return b;
    }),
  );

  const lista = $('#exercicios');
  lista.replaceChildren(
    ...categoriaAtual.exercicios.map((e, i) => {
      const b = document.createElement('button');
      b.className = 'cartao entra';
      b.style.animationDelay = `${i * 60}ms`;
      const bpm = prefs.bpm[e.id] ?? e.bpm;
      b.innerHTML = `
        <div><h2></h2><p></p><div class="pecas"></div></div>
        <div class="cartao-bpm">${bpm}<small>BPM</small></div>`;
      b.querySelector('h2')!.textContent = e.nome;
      b.querySelector('p')!.textContent = e.descricao ?? '';
      b.querySelector('.pecas')!.replaceChildren(
        ...pecasDe(e).map((p) => {
          const i = document.createElement('i');
          i.style.background = CORES[p];
          return i;
        }),
      );
      b.onclick = () => abrirExercicio(e);
      return b;
    }),
  );
  lista.scrollLeft = 0;
}

// ---------------------------------------------------------------- treino

function abrirExercicio(e: Exercicio) {
  exercicio = e;
  compassos = prepararExercicio(e);
  tab.definir(compassos);
  kit.definir(compassos);
  mudarVista('tab');
  motor.atualizar({ bpm: prefs.bpm[e.id] ?? e.bpm });

  const nome = $('#nome-exercicio');
  const novo = nome.cloneNode() as HTMLElement; // recomeça a animação da caixa de seleção
  novo.textContent = e.nome;
  nome.replaceWith(novo);

  $('#tela-lista').hidden = true;
  $('#tela-treino').hidden = false;
  $$('#tela-treino .barra > *').forEach((el, i) => {
    el.classList.remove('entra');
    void el.offsetWidth;
    el.style.animationDelay = `${i * 40}ms`;
    el.classList.add('entra');
  });
  atualizarControles();
}

function voltar() {
  parar();
  $('#tela-treino').hidden = true;
  $('#tela-lista').hidden = false;
  desenharLista();
}

/** sons do momento: o exercício e o exemplo guardam cada um os seus */
function somAtual() {
  return exemploLigado ? prefs.somExemplo : prefs.somExercicio;
}

function aplicarSom() {
  const som = somAtual();
  motor.atualizar({ metronomo: som.metronomo, bateria: som.bateria, fator: exemploLigado ? velocidade : 1 });
}

async function tocar() {
  if (!exercicio) return;
  aplicarSom();
  await motor.iniciar(compassos);
  manterTelaAcesa(true);
  atualizarControles();
}

function parar() {
  motor.parar();
}

function mudarVista(v: Vista) {
  vista = v;
  $('.palco').dataset.vista = v;
  atualizarControles();
}

function ligarExemplo(ligar: boolean) {
  exemploLigado = ligar;
  aplicarSom();
  if (ligar) mudarVista('kit');
}

motor.aoParar = () => {
  exemploLigado = false;
  aplicarSom();
  manterTelaAcesa(false);
  atualizarControles();
};

function mudarBpm(delta: number) {
  if (!exercicio) return;
  const bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, motor.opcoes.bpm + delta));
  motor.atualizar({ bpm }); // durante o toque, vale a partir do próximo compasso
  prefs.bpm[exercicio.id] = bpm;
  salvarPreferencias(prefs);
  atualizarControles();
}

const MODOS: ModoClique[] = ['todos', '2e4', 'some'];
const NOMES_MODO: Record<ModoClique, string> = { todos: 'Todos', '2e4': '2 e 4', some: 'Some e volta' };

function atualizarControles() {
  $('#bpm b').textContent = String(motor.opcoes.bpm);
  const tocar = $('#tocar');
  tocar.classList.toggle('ativo', motor.tocando);
  tocar.querySelector('.rotulo')!.textContent = motor.tocando ? 'Parar' : 'Tocar';
  $('#exemplo').classList.toggle('ativo', exemploLigado);
  $('#exemplo').textContent = exemploLigado ? 'Parar exemplo' : 'Ouvir exemplo';
  $('#velocidades').hidden = !exemploLigado;
  $$('[data-fator]').forEach((b) => b.classList.toggle('ativo', Number(b.dataset.fator) === velocidade));
  $$('.pilula[data-vista]').forEach((b) => b.classList.toggle('ativo', b.dataset.vista === vista));
  $('#modo span').textContent = NOMES_MODO[motor.opcoes.modo];
  const som = somAtual();
  for (const [id, ligado] of [['#som-metronomo', som.metronomo], ['#som-bateria', som.bateria]] as const) {
    const b = $(id);
    b.classList.toggle('ativo', ligado);
    b.setAttribute('aria-pressed', String(ligado));
  }
  $('#ajuste-ms').textContent = `${prefs.ajusteMs > 0 ? '+' : ''}${prefs.ajusteMs} ms`;
  $('#some-com').textContent = String(prefs.someCom);
  $('#some-sem').textContent = String(prefs.someSem);
  $('#misturar').setAttribute('aria-checked', String(prefs.misturar));
}

// ---------------------------------------------------------------- quadro a quadro

let ultimaContagem = 0;
let ultimoStatus = '';

function quadro() {
  requestAnimationFrame(quadro);
  if ($('#tela-treino').hidden) return;

  const pos = motor.posicao(prefs.ajusteMs);
  const tempo = pos ? pos.tempo : -0.6;
  if (vista === 'tab') tab.desenhar({ tempo, tocando: !!pos });
  else kit.desenhar(tempo, pos ? pos.bpm : 0, !!pos);

  // contagem grande em neon
  const el = $('#contagem');
  const contagem = pos && tempo >= -TEMPOS_POR_COMPASSO && tempo < 0 ? Math.floor(tempo) + TEMPOS_POR_COMPASSO + 1 : 0;
  if (contagem !== ultimaContagem) {
    ultimaContagem = contagem;
    if (contagem) {
      el.textContent = String(contagem);
      el.classList.remove('pulso');
      void el.offsetWidth;
      el.classList.add('pulso');
    }
  }

  let status = '';
  let silencio = false;
  if (pos) {
    if (tempo < 0) status = 'Contagem';
    else {
      silencio = motor.cliqueSilencioso(pos.indice);
      status = silencio ? 'Silêncio' : `Compasso ${pos.indice + 1}`;
      if (exemploLigado && velocidade < 1) status += ` · ${Math.round(velocidade * 100)}%`;
    }
  }
  if (status !== ultimoStatus) {
    ultimoStatus = status;
    const s = $('#status');
    s.textContent = status;
    s.classList.toggle('silencio', silencio);
  }
}

// ---------------------------------------------------------------- eventos

$('#voltar').onclick = voltar;
$('#tocar').onclick = () => (motor.tocando ? parar() : tocar());
$('#exemplo').onclick = () => {
  ligarExemplo(!exemploLigado);
  if (!motor.tocando && exemploLigado) tocar();
  else atualizarControles();
};
$$('[data-fator]').forEach(
  (b) =>
    (b.onclick = () => {
      velocidade = Number(b.dataset.fator);
      if (exemploLigado) motor.atualizar({ fator: velocidade }); // vale a partir do próximo compasso
      atualizarControles();
    }),
);
$$('.pilula[data-vista]').forEach((b) => (b.onclick = () => mudarVista(b.dataset.vista as Vista)));
function alternarSom(qual: 'metronomo' | 'bateria') {
  const som = somAtual();
  som[qual] = !som[qual];
  aplicarSom(); // vale na hora, mesmo no meio do compasso
  salvarPreferencias(prefs);
  atualizarControles();
}
$('#som-metronomo').onclick = () => alternarSom('metronomo');
$('#som-bateria').onclick = () => alternarSom('bateria');
$$('.botao-bpm').forEach((b) => (b.onclick = () => mudarBpm(Number(b.dataset.bpm))));
$('#modo').onclick = () => {
  prefs.modo = MODOS[(MODOS.indexOf(prefs.modo) + 1) % MODOS.length];
  motor.atualizar({ modo: prefs.modo });
  salvarPreferencias(prefs);
  atualizarControles();
};

const dialogo = $<HTMLDialogElement>('#ajustes');
$('#abrir-ajustes').onclick = () => {
  $('#aviso-tela').hidden = telaAcesaDisponivel();
  dialogo.showModal();
};
$$('[data-ajuste]').forEach(
  (b) =>
    (b.onclick = () => {
      prefs.ajusteMs = Math.max(-300, Math.min(300, prefs.ajusteMs + Number(b.dataset.ajuste)));
      salvarPreferencias(prefs);
      atualizarControles();
    }),
);
$$('[data-some]').forEach(
  (b) =>
    (b.onclick = () => {
      const [qual, d] = b.dataset.some!.split(':');
      if (qual === 'com') prefs.someCom = Math.max(1, Math.min(8, prefs.someCom + Number(d)));
      else prefs.someSem = Math.max(1, Math.min(8, prefs.someSem + Number(d)));
      motor.atualizar({ someCom: prefs.someCom, someSem: prefs.someSem });
      salvarPreferencias(prefs);
      atualizarControles();
    }),
);
$('#misturar').onclick = () => {
  prefs.misturar = !prefs.misturar;
  motor.atualizar({ misturar: prefs.misturar });
  salvarPreferencias(prefs);
  atualizarControles();
};

// app foi para o fundo (ligação, troca de app): para, para não voltar fora de tempo
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') parar();
});

// teclado no PC: espaço toca/para, setas mudam o BPM
document.addEventListener('keydown', (e) => {
  if ($('#tela-treino').hidden || dialogo.open) return;
  if (e.code === 'Space') { e.preventDefault(); $('#tocar').click(); }
  if (e.code === 'ArrowUp') mudarBpm(1);
  if (e.code === 'ArrowDown') mudarBpm(-1);
});

// para testes no navegador
(window as unknown as { bateria: unknown }).bateria = { motor, kit };

document.fonts.ready.then(() => desenharLista());
desenharLista();
requestAnimationFrame(quadro);
