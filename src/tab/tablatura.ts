// Tablatura rolando em canvas. Cada peça tem uma faixa e uma cor fixa.
// A posição vem do relógio do áudio (Motor.posicao), então a imagem acompanha o som.
import { PECAS, TEMPOS_POR_COMPASSO, type CompassoPronto, type Peca } from '../dados/tipos';

export const CORES: Record<Peca, string> = {
  prato: '#FF9F43',
  ride: '#F7D046',
  chimbal: '#C8F05A',
  caixa: '#F2F2F2',
  tom1: '#5CC8FF',
  tom2: '#2FE0A8',
  surdo: '#FF6FAE',
  bumbo: '#FF4D5E',
  chimbalPe: '#FFC48A',
};

export const NOMES: Record<Peca, string> = {
  prato: 'Prato',
  ride: 'Ride',
  chimbal: 'Chimbal',
  caixa: 'Caixa',
  tom1: 'Tom 1',
  tom2: 'Tom 2',
  surdo: 'Surdo',
  bumbo: 'Bumbo',
  chimbalPe: 'HH pé',
};

const PRATOS = new Set<Peca>(['prato', 'ride', 'chimbal', 'chimbalPe']);
const AZUL = '#4D87FD';

export interface EstadoTab {
  /** posição em tempos (contagem = -4..0) */
  tempo: number;
  tocando: boolean;
}

export class Tablatura {
  private ctx: CanvasRenderingContext2D;
  private compassos: CompassoPronto[] = [];
  private faixas: Peca[] = [];
  private temMaos = false;
  private w = 0;
  private h = 0;
  private dpr = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.medir()).observe(canvas);
    this.medir();
  }

  definir(compassos: CompassoPronto[]) {
    this.compassos = compassos;
    const usadas = new Set<Peca>();
    let maos = false;
    for (const c of compassos) {
      for (const p of c.passos) {
        p.notas.forEach((n) => usadas.add(n.peca));
        if (p.mao) maos = true;
      }
    }
    this.faixas = PECAS.filter((p) => usadas.has(p));
    this.temMaos = maos;
  }

  private medir() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  desenhar(e: EstadoTab) {
    const g = this.ctx;
    const { w, h } = this;
    if (!w || !h) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const colRotulo = Math.min(118, Math.max(84, w * 0.12));
    const topo = 40;
    const alturaMaos = this.temMaos ? 40 : 0;
    const nFaixas = Math.max(1, this.faixas.length);
    const hFaixa = (h - topo - alturaMaos - 6) / nFaixas;
    const xCabeca = colRotulo + (w - colRotulo) * 0.2;
    const temposVisiveis = 5.2;
    const ppt = (w - xCabeca) / temposVisiveis; // pixels por tempo
    const pos = e.tempo;
    const xDe = (tempo: number) => xCabeca + (tempo - pos) * ppt;

    // faixas
    this.faixas.forEach((_, i) => {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,0.018)' : 'rgba(255,255,255,0.04)';
      g.fillRect(colRotulo, topo + i * hFaixa, w - colRotulo, hFaixa);
    });

    const primeiro = Math.floor((pos - (xCabeca - colRotulo) / ppt) / TEMPOS_POR_COMPASSO) - 1;
    const ultimo = Math.ceil((pos + temposVisiveis) / TEMPOS_POR_COMPASSO);
    const n = this.compassos.length;

    for (let b = primeiro; b <= ultimo; b++) {
      const inicioTempo = b * TEMPOS_POR_COMPASSO;
      // linhas de tempo e de compasso
      for (let t = 0; t < TEMPOS_POR_COMPASSO; t++) {
        const x = xDe(inicioTempo + t);
        if (x < colRotulo || x > w) continue;
        g.strokeStyle = t === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.1)';
        g.lineWidth = t === 0 ? 2 : 1;
        g.beginPath();
        g.moveTo(x, topo - 6);
        g.lineTo(x, h - 4);
        g.stroke();
      }

      if (b < 0) {
        // compasso de contagem: números da contagem
        for (let t = 0; t < TEMPOS_POR_COMPASSO; t++) {
          const x = xDe(inicioTempo + t);
          if (x < colRotulo - 20 || x > w + 20) continue;
          g.font = '800 30px Inter, system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = 'rgba(77,135,253,0.85)';
          g.fillText(String(t + 1), x, topo + (h - topo) / 2);
        }
        continue;
      }
      if (!n) continue;
      const c = this.compassos[b % n];

      for (const p of c.passos) {
        const tempoNota = inicioTempo + p.posicao;
        const x = xDe(tempoNota);
        if (x < colRotulo - 30 || x > w + 30) continue;
        const passou = tempoNota < pos - 0.02;
        const distancia = pos - tempoNota; // >0: acabou de passar
        const acerto = e.tocando && distancia >= -0.02 && distancia < 0.22;

        // contagem no topo
        if (x >= colRotulo) {
          const ehTempo = p.posicao % 1 === 0;
          g.font = ehTempo ? '800 22px Inter, system-ui, sans-serif' : '500 16px Inter, system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = ehTempo ? (passou ? 'rgba(255,255,255,0.35)' : '#fff') : 'rgba(255,255,255,0.38)';
          g.fillText(p.contagem, x, topo / 2);
        }

        for (const nota of p.notas) {
          const i = this.faixas.indexOf(nota.peca);
          if (i < 0) continue;
          const y = topo + i * hFaixa + hFaixa / 2;
          const espaco = ppt / 4;
          let r = Math.min(hFaixa * 0.34, espaco * 0.46, 24);
          if (nota.intensidade === 'acento') r *= 1.12;
          if (nota.intensidade === 'ghost') r *= 0.7;
          if (acerto) r *= 1 + (0.22 - distancia) * 1.4;
          this.nota(nota.peca, x, y, r, nota.intensidade, passou && !acerto, acerto);
        }

        if (p.mao && this.temMaos) {
          g.font = '800 22px Inter, system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = passou ? 'rgba(255,255,255,0.3)' : p.mao.toUpperCase() === 'D' ? '#fff' : 'rgba(77,135,253,1)';
          g.fillText(p.mao, x, h - alturaMaos / 2 - 2);
        }
      }
    }

    // coluna de rótulos (fica parada por cima)
    g.fillStyle = '#060606';
    g.fillRect(0, 0, colRotulo, h);
    this.faixas.forEach((peca, i) => {
      const y = topo + i * hFaixa + hFaixa / 2;
      g.fillStyle = CORES[peca];
      g.beginPath();
      g.arc(14, y, 6, 0, Math.PI * 2);
      g.fill();
      g.font = `600 ${Math.min(18, hFaixa * 0.36)}px Inter, system-ui, sans-serif`;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillText(NOMES[peca], 26, y);
    });
    if (this.temMaos) {
      g.font = '600 15px Inter, system-ui, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.textAlign = 'left';
      g.fillText('Mãos', 26, h - alturaMaos / 2 - 2);
    }

    // linha de leitura
    g.save();
    g.shadowColor = AZUL;
    g.shadowBlur = 18;
    g.strokeStyle = AZUL;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(xCabeca, 4);
    g.lineTo(xCabeca, h - 2);
    g.stroke();
    g.restore();
    g.fillStyle = AZUL;
    for (const yy of [4, h - 4]) {
      g.beginPath();
      g.arc(xCabeca, yy, 5, 0, Math.PI * 2);
      g.fill();
    }
  }

  private nota(peca: Peca, x: number, y: number, r: number, int: string, apagada: boolean, acesa: boolean) {
    const g = this.ctx;
    const cor = CORES[peca];
    g.save();
    g.globalAlpha = apagada ? 0.28 : 1;
    if (acesa) {
      g.shadowColor = cor;
      g.shadowBlur = 26;
    }
    g.strokeStyle = cor;
    g.fillStyle = cor;
    if (PRATOS.has(peca)) {
      g.lineWidth = Math.max(3, r * 0.26);
      g.lineCap = 'round';
      const k = r * 0.78;
      g.beginPath();
      g.moveTo(x - k, y - k); g.lineTo(x + k, y + k);
      g.moveTo(x + k, y - k); g.lineTo(x - k, y + k);
      g.stroke();
      if (peca === 'prato' || peca === 'ride') {
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, r * 1.05, 0, Math.PI * 2);
        g.stroke();
      }
    } else if (int === 'ghost') {
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.stroke();
    } else {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    if (int === 'acento') {
      // sinal de acento ">" acima da nota
      g.lineWidth = 2.5;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const ya = y - r - 9;
      g.beginPath();
      g.moveTo(x - 7, ya - 5);
      g.lineTo(x + 6, ya);
      g.lineTo(x - 7, ya + 5);
      g.stroke();
    }
    g.restore();
  }
}
