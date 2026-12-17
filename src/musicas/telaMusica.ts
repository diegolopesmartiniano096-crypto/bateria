// Tela de uma música: controla o Spotify (tocar, pausar, ±10 s, repetir trecho A–B)
// e abre a tablatura importada, se houver.
import * as spotify from '../spotify/spotify';
import type { Exercicio } from '../dados/tipos';
import { chaveMusica, tablaturaDe } from './importadas';
import * as progresso from '../progresso';

export interface MusicaLista {
  nome: string;
  artista: string;
  bpm: number | null;
}

interface Opcoes {
  avisar: (texto: string, ms?: number) => void;
  abrirTablatura: (e: Exercicio) => void;
  voltar: () => void;
}

const CHAVE_FAIXAS = 'bateria.spotify.faixas.v1';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;

/** faixa do Spotify já achada para esta música (para a tablatura sincronizada) */
export function faixaSalva(nome: string): spotify.Faixa | null {
  return faixasSalvas()[chaveMusica(nome)] ?? null;
}

function faixasSalvas(): Record<string, spotify.Faixa> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_FAIXAS) || '{}');
  } catch {
    return {};
  }
}

function mmss(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export class TelaMusica {
  private musica: MusicaLista | null = null;
  private faixa: spotify.Faixa | null = null;
  private estado: spotify.Estado | null = null;
  private timer = 0;
  private trechoA: number | null = null;
  private trechoB: number | null = null;
  private repetir = false;
  private ultimoSalto = 0;
  private ocupado = false;

  constructor(private op: Opcoes) {
    $('#musica-voltar').onclick = () => {
      this.fechar();
      op.voltar();
    };
    $('#mus-conectar').onclick = () => this.conectar();
    $('#mus-tocar').onclick = () => this.alternar();
    $('#mus-voltar10').onclick = () => this.pular(-10_000);
    $('#mus-avancar10').onclick = () => this.pular(10_000);
    $('#mus-a').onclick = () => this.marcar('a');
    $('#mus-b').onclick = () => this.marcar('b');
    $('#mus-repetir').onclick = () => {
      if (this.trechoA === null || this.trechoB === null) {
        op.avisar('Marque o início (A) e o fim (B) do trecho primeiro.');
        return;
      }
      this.repetir = !this.repetir;
      if (this.repetir) this.irPara(this.trechoA);
      this.desenhar();
    };
    $('#mus-treinada').onclick = () => {
      if (!this.musica) return;
      progresso.alternarTreinadaHoje(chaveMusica(this.musica.nome));
      this.desenharTreino();
    };
    $<HTMLTextAreaElement>('#mus-notas').oninput = (e) => {
      if (this.musica) progresso.salvarAnotacao(chaveMusica(this.musica.nome), (e.target as HTMLTextAreaElement).value);
    };
    $('#mus-barra').onclick = (e) => {
      if (!this.faixa) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      this.irPara(((e.clientX - r.left) / r.width) * this.faixa.duracaoMs);
    };
    const quadro = () => {
      requestAnimationFrame(quadro);
      if (!$('#tela-musica').hidden) this.desenharProgresso();
    };
    requestAnimationFrame(quadro);
  }

  async abrir(m: MusicaLista) {
    this.musica = m;
    this.faixa = faixasSalvas()[chaveMusica(m.nome)] ?? null;
    this.trechoA = this.trechoB = null;
    this.repetir = false;
    const nome = $('#musica-nome');
    const novo = nome.cloneNode() as HTMLElement;
    novo.textContent = m.nome;
    nome.replaceWith(novo);
    $('#musica-artista').textContent = m.artista;
    $('#musica-bpm b').textContent = m.bpm ? String(m.bpm) : '—';
    this.desenharTablaturas();
    this.desenharTreino();
    $<HTMLTextAreaElement>('#mus-notas').value = progresso.anotacao(chaveMusica(m.nome));
    this.desenhar();
    if (spotify.conectado()) {
      await this.acharFaixa();
      this.atualizarEstado();
      clearInterval(this.timer);
      this.timer = window.setInterval(() => this.atualizarEstado(), 1500);
    }
  }

  fechar() {
    clearInterval(this.timer);
    this.timer = 0;
  }

  private desenharTreino() {
    if (!this.musica) return;
    const dia = progresso.treinadaEm(chaveMusica(this.musica.nome));
    const hoje = dia === progresso.diaLocal();
    const b = $('#mus-treinada');
    b.classList.toggle('ativo', hoje);
    b.setAttribute('aria-pressed', String(hoje));
    b.textContent = hoje ? '✓ Treinada hoje' : dia ? `Treinei hoje (última: ${progresso.formatarDia(dia)})` : 'Treinei hoje';
  }

  private desenharTablaturas() {
    const caixa = $('#musica-tabs');
    const t = this.musica && tablaturaDe(this.musica.nome);
    if (!t) {
      caixa.innerHTML = '<p class="mus-dica">Sem tablatura ainda. Gere no PC a partir de um MP3 seu e importe em <b>Músicas › Importar tablatura</b>.</p>';
      return;
    }
    caixa.replaceChildren(
      ...t.exercicios.map((e) => {
        const b = document.createElement('button');
        b.className = 'botao botao-secundario';
        b.textContent = e.nome;
        b.onclick = () => this.op.abrirTablatura(e);
        return b;
      }),
    );
  }

  private async conectar() {
    try {
      if (spotify.conectado()) {
        spotify.desconectar();
        this.desenhar();
        return;
      }
      await spotify.entrar();
    } catch (e) {
      this.op.avisar((e as Error).message, 6000);
    }
  }

  private async acharFaixa() {
    if (!this.musica || this.faixa) return;
    try {
      const r = await spotify.buscar(this.musica.nome, this.musica.artista);
      if (r[0]) {
        this.faixa = r[0];
        const salvas = faixasSalvas();
        salvas[chaveMusica(this.musica.nome)] = r[0];
        localStorage.setItem(CHAVE_FAIXAS, JSON.stringify(salvas));
      } else this.op.avisar('Não achei essa música no Spotify.');
    } catch (e) {
      this.op.avisar((e as Error).message, 6000);
    }
    this.desenhar();
  }

  private async atualizarEstado() {
    if (document.visibilityState !== 'visible') return;
    try {
      this.estado = await spotify.estado();
    } catch {
      /* sem conexão por um instante: tenta de novo no próximo ciclo */
    }
    this.desenhar();
  }

  /** a faixa que está tocando agora no Spotify é a desta tela? */
  private ehEsta(): boolean {
    return !!this.faixa && this.estado?.faixa?.id === this.faixa.id;
  }

  private progresso(): number {
    const e = this.estado;
    if (!e || !this.ehEsta()) return this.trechoA ?? 0;
    return e.progressoMs + (e.tocando ? performance.now() - e.lidoEm : 0);
  }

  private async acao(f: () => Promise<void>) {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      await f();
      setTimeout(() => this.atualizarEstado(), 350);
    } catch (e) {
      this.op.avisar((e as Error).message, 6000);
    } finally {
      this.ocupado = false;
    }
  }

  private alternar() {
    if (!this.faixa) return;
    const faixa = this.faixa;
    this.acao(async () => {
      if (this.ehEsta() && this.estado?.tocando) {
        await spotify.pausar();
        if (this.estado) this.estado.tocando = false;
      } else if (this.ehEsta()) {
        await spotify.continuar();
      } else {
        await spotify.tocar(faixa.uri, this.repetir && this.trechoA !== null ? this.trechoA : 0);
      }
    });
  }

  private irPara(ms: number) {
    if (!this.faixa) return;
    const faixa = this.faixa;
    this.acao(async () => {
      if (this.ehEsta()) await spotify.irPara(ms);
      else await spotify.tocar(faixa.uri, ms);
      if (this.estado) {
        this.estado.progressoMs = ms;
        this.estado.lidoEm = performance.now();
      }
    });
  }

  private pular(delta: number) {
    this.irPara(this.progresso() + delta);
  }

  private marcar(qual: 'a' | 'b') {
    const agora = this.progresso();
    if (qual === 'a') {
      this.trechoA = agora;
      if (this.trechoB !== null && this.trechoB <= agora) this.trechoB = null;
    } else {
      if (this.trechoA === null || agora <= this.trechoA + 1000) {
        this.op.avisar('O fim (B) precisa vir pelo menos 1 s depois do início (A).');
        return;
      }
      this.trechoB = agora;
    }
    this.desenhar();
  }

  private desenhar() {
    const conectado = spotify.conectado();
    $('#mus-sem-spotify').hidden = conectado;
    $('#mus-player').hidden = !conectado;
    $('#mus-conectar').textContent = conectado ? 'Desconectar Spotify' : 'Conectar Spotify';
    $('#mus-sem-id').hidden = !!spotify.clientId();

    const capa = $<HTMLImageElement>('#musica-capa');
    if (this.faixa?.capa) {
      if (capa.src !== this.faixa.capa) capa.src = this.faixa.capa;
      capa.hidden = false;
    } else capa.hidden = true;

    const tocandoEsta = this.ehEsta() && !!this.estado?.tocando;
    $('#mus-tocar').classList.toggle('ativo', tocandoEsta);
    $('#mus-tocar').setAttribute('aria-label', tocandoEsta ? 'Pausar' : 'Tocar');
    $('#mus-repetir').classList.toggle('ativo', this.repetir);
    $('#mus-a').textContent = this.trechoA === null ? 'Início A' : `A ${mmss(this.trechoA)}`;
    $('#mus-b').textContent = this.trechoB === null ? 'Fim B' : `B ${mmss(this.trechoB)}`;
    const disp = this.estado?.dispositivo;
    $('#mus-status').textContent = !this.faixa
      ? 'Procurando no Spotify…'
      : this.ehEsta()
        ? `${this.estado?.tocando ? 'Tocando' : 'Pausado'}${disp ? ` no ${disp}` : ''}`
        : `${this.faixa.nome} · ${this.faixa.artistas}`;
  }

  private desenharProgresso() {
    if (!this.faixa) return;
    let p = this.progresso();
    // repetir trecho: ao passar do fim, volta para o início
    if (this.repetir && this.trechoA !== null && this.trechoB !== null && this.ehEsta() && this.estado?.tocando) {
      if (p >= this.trechoB && performance.now() - this.ultimoSalto > 1200) {
        this.ultimoSalto = performance.now();
        this.irPara(this.trechoA);
        p = this.trechoA;
      }
    }
    const d = this.faixa.duracaoMs;
    $('#mus-tempo').textContent = mmss(p);
    $('#mus-total').textContent = mmss(d);
    $('#mus-barra i').style.width = `${Math.min(100, (p / d) * 100)}%`;
    const trecho = $('#mus-barra em');
    if (this.trechoA !== null) {
      const fim = this.trechoB ?? this.trechoA + 300;
      trecho.style.left = `${(this.trechoA / d) * 100}%`;
      trecho.style.width = `${Math.max(0.5, ((fim - this.trechoA) / d) * 100)}%`;
      trecho.hidden = false;
    } else trecho.hidden = true;
  }
}
