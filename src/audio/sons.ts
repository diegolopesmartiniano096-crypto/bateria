// Sons sintetizados na hora (sem arquivos de áudio): metrônomo e peças da bateria.
import type { Intensidade, Peca } from '../dados/tipos';

const VOLUME: Record<Intensidade, number> = { acento: 1, normal: 0.7, ghost: 0.22 };

export class Sons {
  private ruido: AudioBuffer;

  constructor(private ctx: AudioContext, private saida: AudioNode) {
    // 2 s de ruído branco, reaproveitado por caixa, chimbal e pratos
    const n = ctx.sampleRate * 2;
    this.ruido = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.ruido.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }

  /** envelope: sobe rápido até `pico` e cai exponencialmente em `dur` segundos */
  private env(t: number, pico: number, dur: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(pico, 0.0002), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.saida);
    return g;
  }

  private ruidoEm(t: number, dur: number, destino: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.ruido;
    s.connect(destino);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  private tonal(t: number, de: number, para: number, dur: number, vol: number, tipo: OscillatorType = 'sine') {
    const o = this.ctx.createOscillator();
    o.type = tipo;
    o.frequency.setValueAtTime(de, t);
    o.frequency.exponentialRampToValueAtTime(para, t + dur * 0.6);
    o.connect(this.env(t, vol, dur));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private filtro(tipo: BiquadFilterType, freq: number, q = 0.7, destino: AudioNode): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = tipo;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(destino);
    return f;
  }

  /** clique do metrônomo, ligado a uma saída própria (para ligar/desligar na hora) */
  clique(t: number, forte: boolean, saida: AudioNode) {
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = forte ? 2000 : 1300;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(forte ? 0.5 : 0.32, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    g.connect(saida);
    const f = this.filtro('bandpass', forte ? 2000 : 1300, 4, g);
    o.connect(f);
    o.start(t);
    o.stop(t + 0.06);
  }

  tocar(peca: Peca, t: number, int: Intensidade) {
    const v = VOLUME[int];
    switch (peca) {
      case 'bumbo':
        this.tonal(t, 140, 48, 0.38, 0.95 * v);
        this.ruidoEm(t, 0.01, this.filtro('lowpass', 3000, 0.7, this.env(t, 0.25 * v, 0.012)));
        break;
      case 'caixa':
        this.tonal(t, 240, 180, 0.12, 0.45 * v, 'triangle');
        this.ruidoEm(t, 0.2, this.filtro('highpass', 1200, 0.7, this.env(t, 0.55 * v, int === 'ghost' ? 0.1 : 0.2)));
        break;
      case 'chimbal':
        this.ruidoEm(t, 0.06, this.filtro('highpass', 7500, 0.7, this.env(t, 0.32 * v, 0.055)));
        break;
      case 'chimbalPe':
        this.ruidoEm(t, 0.05, this.filtro('bandpass', 6500, 1.5, this.env(t, 0.4 * v, 0.045)));
        break;
      case 'tom1':
        this.tonal(t, 240, 170, 0.32, 0.6 * v);
        this.ruidoEm(t, 0.02, this.filtro('bandpass', 2000, 0.8, this.env(t, 0.1 * v, 0.02)));
        break;
      case 'tom2':
        this.tonal(t, 190, 135, 0.36, 0.6 * v);
        this.ruidoEm(t, 0.02, this.filtro('bandpass', 1800, 0.8, this.env(t, 0.1 * v, 0.02)));
        break;
      case 'surdo':
        this.tonal(t, 125, 82, 0.5, 0.7 * v);
        this.ruidoEm(t, 0.02, this.filtro('bandpass', 1400, 0.8, this.env(t, 0.1 * v, 0.02)));
        break;
      case 'prato':
        this.ruidoEm(t, 1.6, this.filtro('highpass', 4500, 0.5, this.env(t, 0.38 * v, 1.6)));
        this.ruidoEm(t, 0.4, this.filtro('bandpass', 3000, 1, this.env(t, 0.15 * v, 0.4)));
        break;
      case 'ride': {
        this.ruidoEm(t, 0.5, this.filtro('bandpass', 9000, 2, this.env(t, 0.22 * v, 0.5)));
        const sino = this.env(t, 0.06 * v, 0.6);
        for (const f of [3150, 4720]) {
          const o = this.ctx.createOscillator();
          o.type = 'sine';
          o.frequency.value = f;
          o.connect(sino);
          o.start(t);
          o.stop(t + 0.65);
        }
        break;
      }
    }
  }
}
