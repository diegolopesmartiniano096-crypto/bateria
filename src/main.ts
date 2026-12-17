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
import { TelaMusica, type MusicaLista } from './musicas/telaMusica';
import { chaveMusica, importarArquivo, listarImportadas, tablaturaDe } from './musicas/importadas';
import musicasBase from './dados/musicas.json';

registerSW({ immediate: true });

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => Array.from(document.querySelectorAll(sel)) as T[];

const prefs = carregarPreferencias();
const CAT_MUSICAS: Categoria = { nome: 'Músicas', exercicios: [] };
let categorias: Categoria[] = [];
function montarCategorias() {
  // exercícios do app + tablaturas de música importadas + a aba Músicas (Spotify)
  const importadas = listarImportadas().map((m) => ({ nome: m.nome, exercicios: m.exercicios }));
  categorias = [...carregarCategorias(), ...importadas, CAT_MUSICAS];
}
montarCategorias();
let categoriaAtual = categorias.find((c) => c.nome === prefs.categoria) ?? categorias[0];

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
      b.querySelector('.cartao-bpm')!.innerHTML = m.bpm ? `${m.bpm}<small>BPM</small>` : '<small>BPM ?</small>';
      b.onclick = () => abrirMusica(m);
      return b;
    }),
  );
  lista.scrollLeft = 0;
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
(window as unknown as { bateria: unknown }).bateria = {
  motor,
  kit,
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
