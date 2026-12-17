import './estilo.css';
import { registerSW } from 'virtual:pwa-register';
import { Motor, BPM_MAX, BPM_MIN, type ModoClique } from './audio/motor';
import { carregarCategorias, prepararExercicio, type Categoria } from './dados/exercicios';
import { PECAS, TEMPOS_POR_COMPASSO, type CompassoPronto, type Exercicio, type Peca } from './dados/tipos';
import { carregarPreferencias, salvarPreferencias } from './armazenamento';
import { Tablatura, CORES } from './tab/tablatura';
import { VistaBateria } from './kit/vistaBateria';
import { manterTelaAcesa, telaAcesaDisponivel } from './telaAcesa';
import { Gravador, compartilhar } from './gravacao/gravador';
import * as spotify from './spotify/spotify';
import { TelaMusica, faixaSalva, type MusicaLista } from './musicas/telaMusica';
import * as progresso from './progresso';
import { planoDeHoje, type Bloco } from './hoje';
import { gerarPerguntaResposta, gerarViradas, improvisoLivre } from './dados/gerador';
import { Editor, listarMeus } from './meus/editor';
import { chaveMusica, importarArquivo, listarImportadas, tablaturaDe } from './musicas/importadas';
import musicasBase from './dados/musicas.json';

registerSW({ immediate: true });

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];

const prefs = carregarPreferencias();
const CAT_MUSICAS: Categoria = { nome: 'Músicas', exercicios: [] };
const CAT_HOJE: Categoria = { nome: 'Hoje', exercicios: [] };
const CAT_CRIATIVIDADE: Categoria = { nome: 'Criatividade', exercicios: [gerarViradas(), gerarPerguntaResposta(), improvisoLivre()] };
const CAT_MEUS: Categoria = { nome: 'Meus', exercicios: [] };
let categorias: Categoria[] = [];
function montarCategorias() {
  // Hoje + exercícios do app + criatividade + os seus + tablaturas importadas + a aba Músicas (Spotify)
  const importadas = listarImportadas().map((m) => ({ nome: m.nome, exercicios: m.exercicios }));
  CAT_MEUS.exercicios = listarMeus();
  categorias = [CAT_HOJE, ...carregarCategorias(), CAT_CRIATIVIDADE, CAT_MEUS, ...importadas, CAT_MUSICAS];
}
montarCategorias();
let categoriaAtual = categorias.find((c) => c.nome === prefs.categoria) ?? CAT_HOJE;

function acharExercicio(id: string): Exercicio | undefined {
  for (const c of categorias) for (const e of c.exercicios) if (e.id === id) return e;
  return undefined;
}

function listaMusicas(): MusicaLista[] {
  const base = (musicasBase as MusicaLista[]).map((m) => ({ ...m, bpm: prefs.bpmMusica?.[chaveMusica(m.nome)] ?? m.bpm }));
  const nomes = new Set(base.map((m) => chaveMusica(m.nome)));
  for (const t of listarImportadas()) {
    if (!nomes.has(chaveMusica(t.nome))) base.push({ nome: t.nome, artista: t.artista, bpm: t.bpm });
  }
  return base;
}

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

// gravação do treino
const gravador = new Gravador();
let modoGravacao = false;
let arquivosGravados: File[] = [];
let urlVideoGravado = '';

let tempoAviso = 0;
function avisar(texto: string, ms = 4000) {
  const el = $('#aviso');
  el.textContent = texto;
  el.hidden = false;
  clearTimeout(tempoAviso);
  tempoAviso = window.setTimeout(() => (el.hidden = true), ms);
}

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
  if (categoriaAtual === CAT_MUSICAS) {
    desenharMusicas(lista);
    return;
  }
  if (categoriaAtual === CAT_HOJE) {
    desenharHoje(lista);
    return;
  }
  const extras: HTMLElement[] = [];
  if (categoriaAtual === CAT_MEUS) {
    const novo = document.createElement('button');
    novo.className = 'cartao cartao-importar entra';
    novo.innerHTML = '<div><h2>Montar exercício</h2><p>Toque nas casas de uma grade para criar groove ou virada.</p></div><div class="cartao-bpm">+</div>';
    novo.onclick = () => abrirEditor();
    extras.push(novo);
  }
  lista.replaceChildren(
    ...extras,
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
      const rec = progresso.recorde(e.id);
      if (rec) {
        const t = document.createElement('span');
        t.className = 'tag tag-recorde';
        t.textContent = `Recorde ${rec} BPM`;
        b.querySelector('div')!.append(t);
      }
      if (categoriaAtual === CAT_MEUS) {
        const ed = document.createElement('span');
        ed.className = 'tag tag-editar';
        ed.textContent = 'Editar';
        ed.onclick = (ev) => {
          ev.stopPropagation();
          abrirEditor(e);
        };
        b.querySelector('div')!.append(ed);
      }
      b.onclick = () => abrirExercicio(e);
      return b;
    }),
  );
  lista.scrollLeft = 0;
}

function desenharMusicas(lista: HTMLElement) {
  const importar = document.createElement('button');
  importar.className = 'cartao cartao-importar entra';
  importar.innerHTML = '<div><h2>Importar tablatura</h2><p>Arquivo .json gerado no PC a partir de um MP3 seu.</p></div><div class="cartao-bpm">+</div>';
  importar.onclick = () => $<HTMLInputElement>('#importar-arquivo').click();
  lista.replaceChildren(
    importar,
    ...listaMusicas().map((m, i) => {
      const b = document.createElement('button');
      b.className = 'cartao cartao-musica entra';
      b.style.animationDelay = `${(i + 1) * 50}ms`;
      b.innerHTML = `<div><h2></h2><p></p><span class="tag" hidden>Tablatura</span></div><div class="cartao-bpm"></div>`;
      b.querySelector('h2')!.textContent = m.nome;
      b.querySelector('p')!.textContent = m.artista;
      b.querySelector<HTMLElement>('.tag')!.hidden = !tablaturaDe(m.nome);
      const treinada = progresso.treinadaEm(chaveMusica(m.nome));
      if (treinada) {
        const t = document.createElement('span');
        t.className = 'tag tag-treinada';
        t.textContent = treinada === progresso.diaLocal() ? '✓ Treinada hoje' : `Treinada ${progresso.formatarDia(treinada)}`;
        b.querySelector('div')!.append(t);
      }
      b.querySelector('.cartao-bpm')!.innerHTML = m.bpm ? `${m.bpm}<small>BPM</small>` : '<small>BPM ?</small>';
      b.onclick = () => abrirMusica(m);
      return b;
    }),
  );
  lista.scrollLeft = 0;
}

function barraProgresso(frac: number): HTMLElement {
  const d = document.createElement('div');
  d.className = 'barrinha';
  const i = document.createElement('i');
  i.style.width = `${Math.min(100, frac * 100)}%`;
  d.append(i);
  return d;
}

function desenharHoje(lista: HTMLElement) {
  const plano = planoDeHoje();
  const cards: HTMLElement[] = [];

  // resumo: dias seguidos, semana, últimos 7 dias
  const resumo = document.createElement('div');
  resumo.className = 'cartao cartao-resumo entra';
  const seguidos = progresso.diasSeguidos();
  const semana = progresso.minutosSemana();
  const meta = progresso.metaSemana();
  resumo.innerHTML = `<div class="resumo-topo"><h2 class="serifa"></h2><p></p></div>
    <div class="resumo-numeros"><div><b>${seguidos}</b><small>${seguidos === 1 ? 'dia seguido' : 'dias seguidos'}</small></div>
    <div><b>${Math.round(semana)}<span>/${meta}</span></b><small>min na semana</small></div></div>
    <div class="semana"></div>`;
  resumo.querySelector('h2')!.textContent = plano.dia;
  resumo.querySelector('p')!.textContent = plano.tema;
  resumo.querySelector('.resumo-numeros')!.after(barraProgresso(semana / meta));
  const dias = progresso.minutosPorDia(7);
  const maior = Math.max(30, ...dias.map((d) => d.min));
  resumo.querySelector('.semana')!.replaceChildren(
    ...dias.map((d) => {
      const col = document.createElement('div');
      col.className = 'semana-dia' + (d.dia === progresso.diaLocal() ? ' hoje' : '');
      const barra = document.createElement('i');
      barra.style.height = `${Math.max(3, (d.min / maior) * 100)}%`;
      const rot = document.createElement('small');
      rot.textContent = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'][new Date(d.dia + 'T12:00').getDay()];
      col.title = `${Math.round(d.min)} min`;
      col.append(barra, rot);
      return col;
    }),
  );
  cards.push(resumo);

  if (!plano.blocos.length) {
    const livre = document.createElement('div');
    livre.className = 'cartao entra';
    livre.innerHTML = '<div><h2>Dia livre</h2><p>Escolha qualquer categoria lá em cima, ou monte um exercício seu em <b>Meus</b>.</p></div>';
    cards.push(livre);
  }

  plano.blocos.forEach((bl: Bloco, i) => {
    const b = document.createElement('button');
    b.className = 'cartao cartao-bloco entra';
    b.style.animationDelay = `${(i + 1) * 60}ms`;
    let feito = 0;
    if (bl.exercicio) feito = progresso.minutosHoje(bl.exercicio);
    else if (bl.musica && progresso.treinadaEm(chaveMusica(bl.musica)) === progresso.diaLocal()) feito = bl.minutos;
    const ok = feito >= bl.minutos;
    b.classList.toggle('feito', ok);
    b.innerHTML = `<div><span class="bloco-num">${i + 1}</span><h2></h2><p></p></div>
      <div class="bloco-base"><span class="bloco-min">${ok ? '✓ feito' : `${Math.floor(feito)} de ${bl.minutos} min`}</span></div>`;
    b.querySelector('h2')!.textContent = bl.titulo;
    b.querySelector('p')!.textContent = bl.detalhe;
    b.querySelector('.bloco-base')!.append(barraProgresso(feito / bl.minutos));
    b.onclick = () => {
      if (bl.exercicio) {
        const e = acharExercicio(bl.exercicio);
        if (e) abrirExercicio(e);
      } else if (bl.musica) {
        const m = listaMusicas().find((x) => chaveMusica(x.nome) === chaveMusica(bl.musica!));
        if (m) abrirMusica(m);
      }
    };
    cards.push(b);
  });

  const recs = progresso.recordes().slice(0, 6);
  if (recs.length) {
    const r = document.createElement('div');
    r.className = 'cartao cartao-recordes entra';
    r.innerHTML = '<div><h2>Recordes</h2><ul></ul></div>';
    r.querySelector('ul')!.replaceChildren(
      ...recs.map((x) => {
        const li = document.createElement('li');
        li.innerHTML = `<span></span><b>${x.bpm}</b><small>${progresso.formatarDia(x.dia)}</small>`;
        li.querySelector('span')!.textContent = acharExercicio(x.id)?.nome ?? x.id;
        return li;
      }),
    );
    cards.push(r);
  }
  lista.replaceChildren(...cards);
  lista.scrollLeft = 0;
}

const editor = new Editor({
  avisar: (t) => avisar(t),
  voltar: () => {
    $('#tela-editor').hidden = true;
    $('#tela-lista').hidden = false;
    montarCategorias();
    desenharLista();
  },
  aoSalvar: (e) => {
    montarCategorias();
    categoriaAtual = CAT_MEUS;
    $('#tela-editor').hidden = true;
    abrirExercicio(e);
  },
});

function abrirEditor(e?: Exercicio) {
  editor.abrir(e);
  $('#tela-lista').hidden = true;
  $('#tela-editor').hidden = false;
}

const telaMusica = new TelaMusica({
  avisar: (t, ms) => avisar(t, ms),
  voltar: () => {
    $('#tela-musica').hidden = true;
    $('#tela-lista').hidden = false;
    desenharLista();
  },
  abrirTablatura: (e) => {
    telaMusica.fechar();
    $('#tela-musica').hidden = true;
    if (!prefs.misturar) {
      // senão o metrônomo pausaria o Spotify
      prefs.misturar = true;
      motor.atualizar({ misturar: true });
      salvarPreferencias(prefs);
      avisar('Liguei "Tocar junto com o Spotify" para o metrônomo não pausar a música.', 5000);
    }
    abrirExercicio(e);
  },
});

function abrirMusica(m: MusicaLista) {
  $('#tela-lista').hidden = true;
  $('#tela-musica').hidden = false;
  telaMusica.abrir(m);
}

$<HTMLInputElement>('#importar-arquivo').onchange = async (ev) => {
  const input = ev.target as HTMLInputElement;
  const arq = input.files?.[0];
  input.value = '';
  if (!arq) return;
  try {
    const m = await importarArquivo(arq);
    montarCategorias();
    avisar(`Tablatura de "${m.nome}" importada: ${m.exercicios.length} exercício(s).`);
    desenharLista();
  } catch (e) {
    avisar((e as Error).message, 6000);
  }
};

// ---------------------------------------------------------------- treino

function abrirExercicio(e: Exercicio) {
  if (e.gerado) {
    // sorteia de novo a cada vez que abre
    const novo = e.gerado === 'viradas' ? gerarViradas() : gerarPerguntaResposta();
    const i = CAT_CRIATIVIDADE.exercicios.findIndex((x) => x.id === e.id);
    if (i >= 0) CAT_CRIATIVIDADE.exercicios[i] = novo;
    e = novo;
  }
  if (e.ouvirBateria && !prefs.somExercicio.bateria) {
    prefs.somExercicio.bateria = true;
    salvarPreferencias(prefs);
    avisar('Liguei o som da bateria para você ouvir a pergunta.');
  }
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
  pararSeguir();
  parar();
  fecharGravacao();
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
  if (modoGravacao) {
    // a gravação começa antes da contagem, para a contagem entrar no arquivo
    await motor.destravar();
    motor.referencia = gravador.referencia;
    try {
      gravador.iniciar(motor.ctx!);
    } catch (e) {
      avisar(`Não deu para gravar: ${(e as Error).message}`);
      return;
    }
  }
  pararSeguir();
  bpmAntesDeSubir = motor.opcoes.bpm;
  inicioSessao = performance.now();
  bpmMaior = motor.opcoes.bpm;
  usouExemplo = exemploLigado;
  await motor.iniciar(compassos);
  manterTelaAcesa(true);
  atualizarControles();
}

// ---------------------------------------------------------------- sessão, recorde, subir BPM

let inicioSessao = 0;
let bpmMaior = 0;
let usouExemplo = false;
let bpmAntesDeSubir = 0;

function fimDeSessao(id: string, nome: string, bpm: number) {
  if (!inicioSessao) return;
  const seg = (performance.now() - inicioSessao) / 1000;
  inicioSessao = 0;
  progresso.registrarSessao(id, nome, seg, bpm);
  if (seg >= 20 && !usouExemplo) perguntarLimpo(id, bpm);
}

let recordeEmAberto: { id: string; bpm: number } | null = null;
let tempoLimpo = 0;
function perguntarLimpo(id: string, bpm: number) {
  const rec = progresso.recorde(id);
  recordeEmAberto = { id, bpm };
  $('#limpo-texto').textContent = rec ? `${bpm} BPM · recorde ${rec}` : `${bpm} BPM`;
  $('#limpo').hidden = false;
  clearTimeout(tempoLimpo);
  tempoLimpo = window.setTimeout(() => ($('#limpo').hidden = true), 9000);
}
$('#limpo-sim').onclick = () => {
  $('#limpo').hidden = true;
  if (!recordeEmAberto) return;
  const novo = progresso.marcarLimpo(recordeEmAberto.id, recordeEmAberto.bpm);
  avisar(novo ? `Recorde novo: ${recordeEmAberto.bpm} BPM!` : 'Anotado. Seu recorde continua maior.');
  recordeEmAberto = null;
};
$('#limpo-nao').onclick = () => ($('#limpo').hidden = true);

motor.aoCompasso = (indice) => {
  if (!prefs.subirLigado || exemploLigado || indice === 0 || indice % prefs.subirCada !== 0) return;
  motor.atualizar({ bpm: motor.opcoes.bpm + prefs.subirPasso });
  bpmMaior = Math.max(bpmMaior, motor.opcoes.bpm);
  requestAnimationFrame(atualizarControles);
};

// ---------------------------------------------------------------- tablatura junto com o Spotify

let seguindo = false;
let estadoSpotify: spotify.Estado | null = null;
let timerSeguir = 0;

async function lerSpotify() {
  try {
    estadoSpotify = await spotify.estado();
  } catch (e) {
    avisar((e as Error).message, 6000);
    pararSeguir();
  }
}

async function alternarSeguir() {
  if (seguindo) {
    pararSeguir();
    spotify.pausar().catch(() => undefined);
    return;
  }
  if (!exercicio?.sincronia) return;
  const faixa = faixaSalva(exercicio.categoria);
  if (!faixa) {
    avisar('Abra essa música uma vez na aba Músicas para eu achar ela no Spotify.', 6000);
    return;
  }
  parar();
  try {
    const e = await spotify.estado();
    if (e.faixa?.id === faixa.id) {
      if (!e.tocando) await spotify.continuar();
    } else await spotify.tocar(faixa.uri, 0);
  } catch (err) {
    avisar((err as Error).message, 6000);
    return;
  }
  seguindo = true;
  inicioSessao = performance.now();
  usouExemplo = true; // tocando com a música: não pergunta recorde
  await lerSpotify();
  clearInterval(timerSeguir);
  timerSeguir = window.setInterval(lerSpotify, 1000);
  manterTelaAcesa(true);
  atualizarControles();
}

function pararSeguir() {
  if (!seguindo) return;
  seguindo = false;
  clearInterval(timerSeguir);
  estadoSpotify = null;
  if (exercicio) fimDeSessao(exercicio.id, exercicio.nome, exercicio.bpm);
  manterTelaAcesa(false);
  atualizarControles();
}

/** posição da tablatura (em tempos) a partir do ponto em que o Spotify está */
function tempoDoSpotify(): number | null {
  const e = estadoSpotify;
  const inicios = exercicio?.sincronia?.inicios;
  if (!e || !inicios || inicios.length < 2) return null;
  const s = (e.progressoMs + (e.tocando ? performance.now() - e.lidoEm : 0)) / 1000 - prefs.ajusteMs / 1000;
  const dur = (k: number) => inicios[Math.min(k + 1, inicios.length - 1)] - inicios[Math.min(k, inicios.length - 2)];
  if (s < inicios[0]) return ((s - inicios[0]) / dur(0)) * TEMPOS_POR_COMPASSO;
  let k = 0;
  while (k + 1 < inicios.length && inicios[k + 1] <= s) k++;
  return (k + (s - inicios[k]) / dur(k)) * TEMPOS_POR_COMPASSO;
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
  if (ligar) usouExemplo = true;
  aplicarSom();
  if (ligar) mudarVista('kit');
}

motor.aoParar = () => {
  if (exercicio) fimDeSessao(exercicio.id, exercicio.nome, bpmMaior);
  if (prefs.subirLigado && bpmAntesDeSubir && exercicio) {
    // subindo sozinho: na próxima vez começa de novo do BPM de antes
    motor.atualizar({ bpm: bpmAntesDeSubir });
  }
  exemploLigado = false;
  aplicarSom();
  if (gravador.gravando) finalizarGravacao();
  manterTelaAcesa(false);
  atualizarControles();
};

// ---------------------------------------------------------------- gravação

async function abrirGravacao() {
  try {
    await motor.destravar();
    motor.usarMicrofone(true);
    await gravador.abrir(motor.ctx!, $<HTMLVideoElement>('#previa-camera'));
    modoGravacao = true;
    ligarExemplo(false);
    mudarVista('tab');
    avisar('Câmera pronta. Apoie o iPhone de frente para você e toque em Gravar.');
  } catch (e) {
    motor.usarMicrofone(false);
    gravador.fechar();
    const nome = (e as Error).name;
    avisar(
      nome === 'NotAllowedError'
        ? 'Sem permissão para câmera e microfone. Libere em Ajustes do iPhone › Safari › Câmera e Microfone.'
        : `Não deu para abrir a câmera: ${(e as Error).message}`,
      7000,
    );
  }
  atualizarControles();
}

function fecharGravacao() {
  if (!modoGravacao) return;
  if (gravador.gravando) parar();
  gravador.fechar();
  motor.referencia = null;
  motor.usarMicrofone(false);
  modoGravacao = false;
  atualizarControles();
}

function doisDigitos(n: number) {
  return String(n).padStart(2, '0');
}

async function finalizarGravacao() {
  motor.referencia = null;
  const r = await gravador.parar();
  if (!r || !exercicio) return;
  const d = new Date();
  const base = `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}_${doisDigitos(d.getHours())}${doisDigitos(d.getMinutes())}${doisDigitos(d.getSeconds())}_${exercicio.id}_${motor.opcoes.bpm}bpm`;
  const ctx = motor.ctx!;
  const info = {
    versao: 1,
    app: 'bateria-treino',
    data: d.toISOString(),
    exercicio,
    bpm: motor.opcoes.bpm,
    modo: motor.opcoes.modo,
    someCom: motor.opcoes.someCom,
    someSem: motor.opcoes.someSem,
    sons: { metronomo: motor.opcoes.metronomo, bateria: motor.opcoes.bateria },
    canais: { esquerdo: 'microfone', direito: 'clique de referencia em todos os tempos' },
    arquivoVideo: `${base}.${r.extensao}`,
    mime: r.mime,
    duracaoSeg: r.duracaoSeg,
    latencia: { saida: ctx.outputLatency || 0, base: ctx.baseLatency || 0 },
    // inicio de cada compasso em segundos desde o começo da gravação (indice -1 = contagem)
    compassos: motor.historico.map((c) => ({
      indice: c.indice,
      inicio: +(c.inicio - r.inicioCtx).toFixed(4),
      segPorTempo: +c.segPorTempo.toFixed(5),
    })),
  };
  arquivosGravados = [
    new File([r.video], info.arquivoVideo, { type: r.mime }),
    new File([JSON.stringify(info, null, 2)], `${base}.json`, { type: 'application/json' }),
  ];
  URL.revokeObjectURL(urlVideoGravado);
  urlVideoGravado = URL.createObjectURL(r.video);
  $<HTMLVideoElement>('#video-gravado').src = urlVideoGravado;
  const min = Math.floor(r.duracaoSeg / 60);
  const seg = Math.round(r.duracaoSeg % 60);
  $('#gravacao-info').textContent = `${exercicio.nome} · ${motor.opcoes.bpm} BPM · ${min}:${doisDigitos(seg)}`;
  $<HTMLDialogElement>('#gravacao').showModal();
}

function mudarBpm(delta: number) {
  if (!exercicio) return;
  const bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, motor.opcoes.bpm + delta));
  motor.atualizar({ bpm }); // durante o toque, vale a partir do próximo compasso
  if (motor.tocando) bpmMaior = Math.max(bpmMaior, bpm);
  prefs.bpm[exercicio.id] = bpm;
  salvarPreferencias(prefs);
  atualizarControles();
}

const MODOS: ModoClique[] = ['todos', '2e4', 'some', 'diminui', 'desafio'];
const NOMES_MODO: Record<ModoClique, string> = {
  todos: 'Todos',
  '2e4': '2 e 4',
  some: 'Some e volta',
  diminui: 'Some aos poucos',
  desafio: 'Desafio',
};
const EXPLICA_MODO: Partial<Record<ModoClique, string>> = {
  diminui: 'Some aos poucos: 2 compassos com todos os tempos, 2 só no 1 e no 3, 2 só no 1 e 2 sem nada.',
  desafio: 'Desafio: 2 compassos de clique e depois só você. Grave (●) e me mande, que eu digo se você correu ou atrasou.',
};

function atualizarControles() {
  $('#bpm b').textContent = String(motor.opcoes.bpm);
  const tocar = $('#tocar');
  tocar.classList.toggle('ativo', motor.tocando);
  tocar.querySelector('.rotulo')!.textContent = motor.tocando ? 'Parar' : modoGravacao ? 'Gravar' : 'Tocar';
  tocar.classList.toggle('gravar', modoGravacao);
  $('#modo-gravar').setAttribute('aria-pressed', String(modoGravacao));
  $<HTMLButtonElement>('#exemplo').disabled = modoGravacao;
  const cam = $('#camera');
  cam.hidden = !modoGravacao;
  cam.classList.toggle('gravando', gravador.gravando);
  cam.querySelector('b')!.textContent = gravador.gravando ? 'Gravando' : 'Pronto';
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
  $('#subir').setAttribute('aria-pressed', String(prefs.subirLigado));
  $('#subir').classList.toggle('ativo', prefs.subirLigado);
  $('#subir-passo').textContent = String(prefs.subirPasso);
  $('#subir-cada').textContent = String(prefs.subirCada);
  $('#meta-min').textContent = `${progresso.metaSemana()} min`;
  const podeSeguir = !!exercicio?.sincronia && spotify.conectado();
  $('#seguir').hidden = !podeSeguir;
  $('#seguir').classList.toggle('ativo', seguindo);
  $('#seguir').textContent = seguindo ? 'Parar Spotify' : 'Tocar com Spotify';
}

// ---------------------------------------------------------------- quadro a quadro

let ultimaContagem = 0;
let ultimoStatus = '';

function quadro() {
  requestAnimationFrame(quadro);
  if ($('#tela-treino').hidden) return;

  if (seguindo) {
    const t = tempoDoSpotify();
    const tempoS = t ?? -0.6;
    if (vista === 'tab') tab.desenhar({ tempo: tempoS, tocando: t !== null });
    else kit.desenhar(tempoS, exercicio?.bpm ?? 0, t !== null);
    const st = t === null ? 'Spotify' : t < 0 ? 'Spotify · entrando' : `Spotify · compasso ${Math.floor(t / TEMPOS_POR_COMPASSO) + 1}`;
    if (st !== ultimoStatus) {
      ultimoStatus = st;
      $('#status').textContent = st;
    }
    return;
  }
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
$('#modo-gravar').onclick = () => (modoGravacao ? fecharGravacao() : abrirGravacao());
$('#salvar').onclick = async () => {
  const r = await compartilhar(arquivosGravados);
  if (r === 'cancelado') return;
  $<HTMLDialogElement>('#gravacao').close();
  avisar(r === 'baixado' ? 'Arquivos baixados.' : 'Gravação enviada.');
};
$('#descartar').onclick = () => {
  if (!confirm('Descartar esta gravação? Ela não fica salva em lugar nenhum.')) return;
  arquivosGravados = [];
  $<HTMLDialogElement>('#gravacao').close();
};
$('#tocar').onclick = () => (motor.tocando ? parar() : tocar());
$('#seguir').onclick = () => alternarSeguir();
$('#subir').onclick = () => {
  prefs.subirLigado = !prefs.subirLigado;
  salvarPreferencias(prefs);
  if (prefs.subirLigado) avisar(`Subindo +${prefs.subirPasso} BPM a cada ${prefs.subirCada} compassos. Ao parar, volta para o BPM de antes.`, 5000);
  atualizarControles();
};
$$('[data-subir]').forEach(
  (b) =>
    (b.onclick = () => {
      const [qual, d] = b.dataset.subir!.split(':');
      if (qual === 'passo') prefs.subirPasso = Math.max(1, Math.min(10, prefs.subirPasso + Number(d)));
      else prefs.subirCada = Math.max(1, Math.min(16, prefs.subirCada + Number(d)));
      salvarPreferencias(prefs);
      atualizarControles();
    }),
);
$$('[data-meta]').forEach(
  (b) =>
    (b.onclick = () => {
      progresso.definirMeta(progresso.metaSemana() + Number(b.dataset.meta));
      atualizarControles();
    }),
);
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
  const explica = EXPLICA_MODO[prefs.modo];
  if (explica) avisar(explica, 6000);
  salvarPreferencias(prefs);
  atualizarControles();
};

const dialogo = $<HTMLDialogElement>('#ajustes');
const abrirAjustes = () => {
  $('#aviso-tela').hidden = telaAcesaDisponivel();
  $('#spotify-retorno').textContent = spotify.enderecoRetorno();
  $<HTMLInputElement>('#spotify-id').value = spotify.clientId();
  dialogo.showModal();
};
document.querySelectorAll<HTMLElement>('.abre-ajustes').forEach((b) => (b.onclick = abrirAjustes));
$<HTMLInputElement>('#spotify-id').onchange = (e) => spotify.definirClientId((e.target as HTMLInputElement).value);
$('#copiar-retorno').onclick = async () => {
  try {
    await navigator.clipboard.writeText(spotify.enderecoRetorno());
    avisar('Endereço copiado.');
  } catch {
    avisar('Não deu para copiar; selecione o texto e copie.');
  }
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
  // seguindo o Spotify, a música continua tocando: só o metrônomo do app para
  if (document.visibilityState === 'hidden') parar();
});

// teclado no PC: espaço toca/para, setas mudam o BPM
document.addEventListener('keydown', (e) => {
  if ($('#tela-treino').hidden || dialogo.open) return;
  if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) return;
  if (e.code === 'Space') { e.preventDefault(); $('#tocar').click(); }
  if (e.code === 'ArrowUp') mudarBpm(1);
  if (e.code === 'ArrowDown') mudarBpm(-1);
});

// para testes no navegador
(window as unknown as { bateria: unknown }).bateria = {
  motor,
  kit,
  progresso,
  abrirExercicio,
  acharExercicio,
  get arquivosGravados() {
    return arquivosGravados;
  },
};

// volta do login do Spotify
spotify.tratarRetorno().then((r) => {
  if (!r) return;
  avisar(r === 'conectou' ? 'Spotify conectado.' : 'O login do Spotify não deu certo. Tente de novo.', 5000);
  if (r === 'conectou') {
    categoriaAtual = CAT_MUSICAS;
    desenharLista();
  }
});

document.fonts.ready.then(() => desenharLista());
desenharLista();
requestAnimationFrame(quadro);
