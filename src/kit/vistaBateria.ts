// Vista "Bateria": a foto da bateria com cada peça acendendo na hora do toque.
// Tudo é calculado a partir da posição do relógio do áudio (sem estado), então fica
// sempre em sincronia com o som, em qualquer BPM ou velocidade.
import { TEMPOS_POR_COMPASSO, type CompassoPronto, type Intensidade, type Peca } from '../dados/tipos';
import { CORES } from '../tab/tablatura';
import urlImagem from '../assets/bateria.webp';

/** Região de cada peça na imagem, em fração da imagem inteira (0 a 1). */
interface Regiao {
  x: number;
  y: number;
  rx: number;
  ry: number;
  prato?: boolean;
}

const REGIOES: Record<Peca, Regiao> = {
  prato: { x: 0.341, y: 0.183, rx: 0.0815, ry: 0.045, prato: true },
  ride: { x: 0.679, y: 0.235, rx: 0.0815, ry: 0.04, prato: true },
  chimbal: { x: 0.239, y: 0.359, rx: 0.058, ry: 0.025, prato: true },
  chimbalPe: { x: 0.246, y: 0.818, rx: 0.032, ry: 0.022 },
  caixa: { x: 0.365, y: 0.5, rx: 0.058, ry: 0.062 },
  tom1: { x: 0.439, y: 0.386, rx: 0.054, ry: 0.086 },
  tom2: { x: 0.559, y: 0.386, rx: 0.054, ry: 0.086 },
  surdo: { x: 0.65, y: 0.566, rx: 0.066, ry: 0.131 },
  bumbo: { x: 0.495, y: 0.7, rx: 0.105, ry: 0.193 },
};

// recorte da imagem onde está a bateria (o resto é só fundo)
const RECORTE = { x: 0.14, y: 0.08, w: 0.74, h: 0.82 };

const NOME_CURTO: Partial<Record<Peca, string>> = { chimbalPe: 'pé esq.', bumbo: 'pé dir.' };

const BRILHO_SEG = 0.42; // quanto tempo a peça fica acesa
const ANTECIPA_SEG = 0.55; // quanto antes o anel começa a fechar

const FORCA: Record<Intensidade, number> = { acento: 1, normal: 0.75, ghost: 0.35 };

export class VistaBateria {
  private ctx: CanvasRenderingContext2D;
  private img = new Image();
  private pronta = false;
  private compassos: CompassoPronto[] = [];
  private w = 0;
  private h = 0;
  private dpr = 1;
  /** mostrar todas as regiões acesas (para conferir as posições) */
  depurar = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.img.onload = () => (this.pronta = true);
    this.img.src = urlImagem;
    new ResizeObserver(() => this.medir()).observe(canvas);
    this.medir();
  }

  definir(compassos: CompassoPronto[]) {
    this.compassos = compassos;
  }

  private medir() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** tempo: posição em tempos; bpm: andamento efetivo; tocando: se há som rolando */
  desenhar(tempo: number, bpm: number, tocando: boolean) {
    const g = this.ctx;
    const { w, h } = this;
    if (!w || !h) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.pronta) return;

    // encaixa o recorte da bateria no espaço disponível
    const iw = this.img.naturalWidth;
    const ih = this.img.naturalHeight;
    const sw = RECORTE.w * iw;
    const sh = RECORTE.h * ih;
    const escala = Math.min(w / sw, h / sh);
    const dw = sw * escala;
    const dh = sh * escala;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    // fração da imagem inteira -> pixel na tela
    const px = (fx: number) => dx + (fx - RECORTE.x) * iw * escala;
    const py = (fy: number) => dy + (fy - RECORTE.y) * ih * escala;
    const pr = (f: number) => f * iw * escala;
    const prY = (f: number) => f * ih * escala;

    g.save();
    g.globalAlpha = 0.92;
    g.drawImage(this.img, RECORTE.x * iw, RECORTE.y * ih, sw, sh, dx, dy, dw, dh);
    g.restore();
    // bordas somem no fundo da tela
    // vinheta elíptica do tamanho da imagem: as bordas da foto somem no preto
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(dw / dh, 1);
    const vin = g.createRadialGradient(0, 0, dh * 0.36, 0, 0, dh * 0.53);
    vin.addColorStop(0, 'rgba(4,4,4,0)');
    vin.addColorStop(1, 'rgba(4,4,4,1)');
    g.fillStyle = vin;
    g.fillRect(-w, -h, w * 2, h * 2);
    g.restore();

    if (this.depurar) {
      for (const [peca, r] of Object.entries(REGIOES) as [Peca, Regiao][]) {
        this.acender(peca, px(r.x), py(r.y), pr(r.rx), prY(r.ry), 0.8, 0, 1);
      }
      return;
    }
    if (!tocando || !this.compassos.length || bpm <= 0) return;

    const segPorTempo = 60 / bpm;
    const janelaAtras = BRILHO_SEG / segPorTempo;
    const janelaFrente = ANTECIPA_SEG / segPorTempo;
    const n = this.compassos.length;
    const b0 = Math.floor((tempo - janelaAtras) / TEMPOS_POR_COMPASSO);
    const b1 = Math.floor((tempo + janelaFrente) / TEMPOS_POR_COMPASSO);

    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let b = Math.max(0, b0); b <= b1; b++) {
      const c = this.compassos[b % n];
      for (const p of c.passos) {
        const tNota = b * TEMPOS_POR_COMPASSO + p.posicao;
        const dt = (tempo - tNota) * segPorTempo; // segundos desde o toque (negativo = ainda vem)
        if (dt < -ANTECIPA_SEG || dt > BRILHO_SEG) continue;
        for (const nota of p.notas) {
          const r = REGIOES[nota.peca];
          const x = px(r.x);
          const y = py(r.y);
          const rx = pr(r.rx);
          const ry = prY(r.ry);
          if (dt < 0) this.anelChegando(nota.peca, x, y, rx, ry, -dt / ANTECIPA_SEG);
          else {
            const k = 1 - dt / BRILHO_SEG;
            this.acender(nota.peca, x, y, rx, ry, FORCA[nota.intensidade] * k * k, dt, tNota);
            if (p.mao) this.rotulo(p.mao, x, y - ry - 8 - dt * 40, k);
            else if (NOME_CURTO[nota.peca] && dt < 0.25) this.rotulo(NOME_CURTO[nota.peca]!, x, y + ry + 18, k, 15);
          }
        }
      }
    }
    g.restore();
  }

  /** anel que fecha sobre a peça antes do toque (antecipa o que vem) */
  private anelChegando(peca: Peca, x: number, y: number, rx: number, ry: number, falta: number) {
    const g = this.ctx;
    const s = 1 + falta * 0.9;
    g.save();
    g.globalAlpha = (1 - falta) * 0.75;
    g.strokeStyle = CORES[peca];
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(x, y, rx * s, ry * s, 0, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  private acender(peca: Peca, x: number, y: number, rx: number, ry: number, forca: number, dt: number, semente: number) {
    const g = this.ctx;
    const cor = CORES[peca];
    const prato = REGIOES[peca].prato;

    // brilho grande em volta
    const raio = Math.max(rx, ry) * (1.9 + forca * 0.6);
    const grad = g.createRadialGradient(x, y, 0, x, y, raio);
    grad.addColorStop(0, hexA(cor, 0.55 * forca));
    grad.addColorStop(0.45, hexA(cor, 0.22 * forca));
    grad.addColorStop(1, hexA(cor, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, raio, 0, Math.PI * 2);
    g.fill();

    // a própria peça acesa
    g.save();
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = hexA(cor, (prato ? 0.45 : 0.38) * forca);
    g.fill();
    g.shadowColor = cor;
    g.shadowBlur = 18 * forca;
    g.strokeStyle = hexA(cor, Math.min(1, 0.4 + forca));
    g.lineWidth = 2.5;
    g.stroke();
    g.restore();

    // onda que se espalha
    const onda = 1 + dt * 2.4;
    g.save();
    g.globalAlpha = Math.max(0, forca * (1 - dt / BRILHO_SEG));
    g.strokeStyle = cor;
    g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(x, y, rx * onda, ry * onda, 0, 0, Math.PI * 2);
    g.stroke();
    g.restore();

    // partículas (posição fixa por nota: sem estado guardado)
    const qtd = prato ? 10 : 7;
    for (let i = 0; i < qtd; i++) {
      const a = aleatorio(semente * 13.7 + i) * Math.PI * 2;
      const vel = 60 + aleatorio(semente * 7.1 + i * 3.3) * 90;
      const d = dt * vel;
      const pxp = x + Math.cos(a) * (rx + d);
      const pyp = y + Math.sin(a) * (ry + d) - dt * dt * 40;
      g.fillStyle = hexA(cor, forca);
      g.beginPath();
      g.arc(pxp, pyp, 1.6 + forca * 1.4, 0, Math.PI * 2);
      g.fill();
    }
  }

  private rotulo(texto: string, x: number, y: number, k: number, tam = 22) {
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = Math.min(1, k * 1.4);
    g.font = `800 ${tam}px Inter, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#000';
    g.shadowBlur = 8;
    g.fillStyle = '#fff';
    g.fillText(texto, x, y);
    g.restore();
  }
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}

function aleatorio(s: number): number {
  const x = Math.sin(s * 127.1) * 43758.5453;
  return x - Math.floor(x);
}
