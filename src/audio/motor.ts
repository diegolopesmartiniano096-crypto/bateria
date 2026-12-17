// Motor de tempo: agenda clique e notas no relógio do Web Audio, sempre um pouco à frente.
// O relógio do áudio (ctx.currentTime) é a única referência de tempo — a tablatura lê o
// mesmo relógio, então som e imagem não escorregam um do outro.
import { TEMPOS_POR_COMPASSO, type CompassoPronto } from '../dados/tipos';
import { Sons } from './sons';

/**
 * todos · 2e4 · some (some e volta) ·
 * diminui (some aos poucos: todos → 1 e 3 → só o 1 → nada, 2 compassos cada) ·
 * desafio (2 compassos de clique e depois só você)
 */
export type ModoClique = 'todos' | '2e4' | 'some' | 'diminui' | 'desafio';

export interface OpcoesMotor {
  bpm: number;
  modo: ModoClique;
  /** "some e volta": compassos com clique */
  someCom: number;
  /** "some e volta": compassos em silêncio */
  someSem: number;
  /** ouvir o som do metrônomo */
  metronomo: boolean;
  /** ouvir o som da bateria tocando o exercício */
  bateria: boolean;
  /** misturar com outros apps (Spotify) em vez de interromper */
  misturar: boolean;
  /** velocidade (1 = normal, 0.5 = metade): usado para ver o exemplo devagar */
  fator: number;
}

export interface CompassoAgendado {
  inicio: number;
  segPorTempo: number;
  /** -1 = compasso de contagem; 0, 1, 2... = compassos do exercício (já em loop) */
  indice: number;
}

export interface Posicao {
  /** posição em tempos desde o início do 1º compasso do exercício (contagem fica em -4..0) */
  tempo: number;
  indice: number;
  bpm: number;
}

const ANTECEDENCIA = 0.2; // segundos agendados à frente
const INTERVALO_MS = 25;

export const BPM_MIN = 30;
export const BPM_MAX = 220;

function criarTicker(cb: () => void): { parar: () => void } {
  // timer num Worker: não sofre com travadas da tela principal
  try {
    const codigo = `let id;onmessage=e=>{clearInterval(id);if(e.data>0)id=setInterval(()=>postMessage(0),e.data)}`;
    const url = URL.createObjectURL(new Blob([codigo], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = cb;
    w.postMessage(INTERVALO_MS);
    return { parar: () => { w.postMessage(0); w.terminate(); URL.revokeObjectURL(url); } };
  } catch {
    const id = setInterval(cb, INTERVALO_MS);
    return { parar: () => clearInterval(id) };
  }
}

export class Motor {
  ctx: AudioContext | null = null;
  private sessao: GainNode | null = null;
  // três saídas separadas: dá para ligar e desligar cada som na hora
  private busClique: GainNode | null = null;
  private busBateria: GainNode | null = null;
  private busContagem: GainNode | null = null;
  private sons: Sons | null = null;
  private ticker: { parar: () => void } | null = null;
  private compassos: CompassoPronto[] = [];
  private agenda: CompassoAgendado[] = [];
  private proximoInicio = 0;
  private proximoIndice = -1;
  opcoes: OpcoesMotor;
  tocando = false;
  aoParar: (() => void) | null = null;
  /** chamado antes de agendar cada compasso do exercício (dá para mudar o BPM aqui) */
  aoCompasso: ((indice: number) => void) | null = null;
  /** saída extra que recebe um clique em TODOS os tempos (para alinhar gravações) */
  referencia: AudioNode | null = null;
  /** todos os compassos agendados desde o início (a agenda normal é podada) */
  historico: CompassoAgendado[] = [];
  private comMicrofone = false;

  constructor(opcoes: OpcoesMotor) {
    this.opcoes = { ...opcoes };
  }

  /** Tem que ser chamado dentro de um toque na tela (exigência do iOS). */
  async destravar() {
    this.aplicarSessaoDeAudio();
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx.addEventListener('statechange', () => {
        // ligação, Siri ou outro app tomou o áudio: para em vez de seguir fora de tempo
        if (this.tocando && this.ctx?.state !== 'running') this.parar();
      });
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
    // buffer mudo de 1 amostra: acorda o áudio no iOS
    const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.connect(this.ctx.destination);
    s.start();
  }

  private aplicarSessaoDeAudio() {
    // Safari 16.4+: "ambient" mistura com o Spotify (mas respeita a chave de silencioso);
    // "playback" toca mesmo no silencioso, mas pausa o Spotify.
    const sessao = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (!sessao) return;
    // gravando: o iPhone precisa tocar e ouvir o microfone ao mesmo tempo
    sessao.type = this.comMicrofone ? 'play-and-record' : this.opcoes.misturar ? 'ambient' : 'playback';
  }

  /** liga/desliga o uso do microfone junto com o som (modo gravação) */
  usarMicrofone(ligar: boolean) {
    this.comMicrofone = ligar;
    this.aplicarSessaoDeAudio();
  }

  atualizar(parcial: Partial<OpcoesMotor>) {
    const antes = this.opcoes.misturar;
    Object.assign(this.opcoes, parcial);
    this.opcoes.bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(this.opcoes.bpm)));
    if (parcial.misturar !== undefined && parcial.misturar !== antes) this.aplicarSessaoDeAudio();
    this.aplicarVolumes();
  }

  /** liga/desliga metrônomo e bateria na hora (até o que já foi agendado) */
  private aplicarVolumes() {
    const ctx = this.ctx;
    if (!ctx || !this.busClique || !this.busBateria || !this.busContagem) return;
    const { metronomo, bateria } = this.opcoes;
    const t = ctx.currentTime;
    this.busClique.gain.setTargetAtTime(metronomo ? 1 : 0, t, 0.008);
    this.busBateria.gain.setTargetAtTime(bateria ? 1 : 0, t, 0.008);
    // a contagem toca se houver algum som ligado
    this.busContagem.gain.setTargetAtTime(metronomo || bateria ? 1 : 0, t, 0.008);
  }

  async iniciar(compassos: CompassoPronto[]) {
    await this.destravar();
    const ctx = this.ctx!;
    this.pararSom();
    this.compassos = compassos;
    this.sessao = ctx.createGain();
    this.sessao.connect(ctx.destination);
    const bus = () => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.sessao!);
      return g;
    };
    this.busClique = bus();
    this.busBateria = bus();
    this.busContagem = bus();
    this.aplicarVolumes();
    this.sons = new Sons(ctx, this.busBateria);
    this.agenda = [];
    this.historico = [];
    this.proximoInicio = ctx.currentTime + 0.12;
    this.proximoIndice = -1;
    this.tocando = true;
    this.agendar();
    this.ticker = criarTicker(() => this.agendar());
  }

  parar() {
    if (!this.tocando) return;
    this.pararSom();
    this.tocando = false;
    this.agenda = [];
    this.aoParar?.();
  }

  private pararSom() {
    this.ticker?.parar();
    this.ticker = null;
    if (this.sessao && this.ctx) {
      const g = this.sessao;
      g.gain.cancelScheduledValues(this.ctx.currentTime);
      g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.01);
      setTimeout(() => g.disconnect(), 120);
    }
    this.sessao = null;
    this.busClique = this.busBateria = this.busContagem = null;
    this.sons = null;
  }

  /** Em quais tempos do compasso `indice` o metrônomo toca. */
  temposDoClique(indice: number): number[] {
    const todos = [0, 1, 2, 3];
    if (indice < 0) return todos;
    switch (this.opcoes.modo) {
      case '2e4':
        return [1, 3];
      case 'some': {
        const ciclo = this.opcoes.someCom + this.opcoes.someSem;
        return ciclo > 0 && indice % ciclo >= this.opcoes.someCom ? [] : todos;
      }
      case 'diminui':
        return [todos, [0, 2], [0], []][Math.floor(indice / 2) % 4];
      case 'desafio':
        return indice < 2 ? todos : [];
      default:
        return todos;
    }
  }

  /** O compasso `indice` está sem clique nenhum? */
  cliqueSilencioso(indice: number): boolean {
    return indice >= 0 && this.temposDoClique(indice).length === 0;
  }

  private agendar() {
    const ctx = this.ctx;
    if (!ctx || !this.tocando) return;
    while (this.proximoInicio < ctx.currentTime + ANTECEDENCIA) {
      if (this.proximoIndice >= 0) this.aoCompasso?.(this.proximoIndice);
      this.agendarCompasso(this.proximoInicio, this.proximoIndice);
      const spt = 60 / (this.opcoes.bpm * this.opcoes.fator);
      const c = { inicio: this.proximoInicio, segPorTempo: spt, indice: this.proximoIndice };
      this.agenda.push(c);
      this.historico.push(c);
      this.proximoInicio += spt * TEMPOS_POR_COMPASSO;
      this.proximoIndice++;
    }
    // guarda só o que a tela ainda pode precisar
    while (this.agenda.length > 4 && this.agenda[1].inicio < ctx.currentTime - 1) this.agenda.shift();
  }

  private agendarCompasso(inicio: number, indice: number) {
    const sons = this.sons;
    if (!sons || !this.busClique || !this.busContagem) return;
    const spt = 60 / (this.opcoes.bpm * this.opcoes.fator);
    const { modo } = this.opcoes;

    // clique (sempre agendado; a saída liga/desliga o som)
    if (indice < 0) {
      for (let t = 0; t < TEMPOS_POR_COMPASSO; t++) sons.clique(inicio + t * spt, t === 0, this.busContagem);
    } else {
      for (const t of this.temposDoClique(indice)) sons.clique(inicio + t * spt, t === 0 && modo !== '2e4', this.busClique);
    }

    // referência da gravação: clique em todos os tempos, sem exceção (vai só para o arquivo)
    if (this.referencia) {
      for (let t = 0; t < TEMPOS_POR_COMPASSO; t++) sons.clique(inicio + t * spt, t === 0, this.referencia);
    }

    // notas do exercício tocadas pela bateria
    if (indice >= 0 && this.compassos.length) {
      const c = this.compassos[indice % this.compassos.length];
      for (const p of c.passos) {
        const t = inicio + p.posicao * spt;
        for (const n of p.notas) sons.tocar(n.peca, t, n.intensidade);
      }
    }
  }

  /** Onde a música está AGORA para quem ouve, já descontando atraso do áudio e o ajuste manual. */
  posicao(ajusteMs: number): Posicao | null {
    const ctx = this.ctx;
    if (!ctx || !this.tocando || !this.agenda.length) return null;
    const atrasoSaida = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    const t = ctx.currentTime - atrasoSaida - ajusteMs / 1000;
    let c = this.agenda[0];
    for (const a of this.agenda) {
      if (a.inicio <= t) c = a;
      else break;
    }
    const tempo = c.indice * TEMPOS_POR_COMPASSO + (t - c.inicio) / c.segPorTempo;
    return { tempo, indice: Math.floor(tempo / TEMPOS_POR_COMPASSO), bpm: 60 / c.segPorTempo };
  }
}
