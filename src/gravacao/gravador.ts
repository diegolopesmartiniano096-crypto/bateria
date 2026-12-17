// Grava vídeo (câmera) + áudio enquanto você toca.
// O áudio do arquivo é estéreo:
//   canal esquerdo = microfone do iPhone (seus toques nos pads)
//   canal direito  = clique de referência em todos os tempos, gerado pelo próprio app
// Assim a análise no PC sabe exatamente onde caía cada tempo, sem depender de atrasos.

export interface ResultadoGravacao {
  video: Blob;
  extensao: string;
  mime: string;
  duracaoSeg: number;
  /** hora do relógio do áudio em que a gravação começou */
  inicioCtx: number;
}

function escolherFormato(): { mime: string; extensao: string } {
  const opcoes = [
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', extensao: 'mp4' },
    { mime: 'video/mp4', extensao: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', extensao: 'webm' },
    { mime: 'video/webm', extensao: 'webm' },
  ];
  for (const o of opcoes) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(o.mime)) return o;
  return { mime: '', extensao: 'mp4' };
}

export class Gravador {
  private camera: MediaStream | null = null;
  private fonteMic: MediaStreamAudioSourceNode | null = null;
  private destino: MediaStreamAudioDestinationNode | null = null;
  private gravador: MediaRecorder | null = null;
  private pedacos: Blob[] = [];
  private inicioCtx = 0;
  private inicioMs = 0;
  /** onde o motor manda o clique de referência */
  referencia: GainNode | null = null;

  get aberto() {
    return !!this.camera;
  }
  get gravando() {
    return this.gravador?.state === 'recording';
  }

  /** Pede câmera e microfone. Tem que ser chamado num toque na tela. */
  async abrir(ctx: AudioContext, previa: HTMLVideoElement) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador não permite gravar.');
    this.camera = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    previa.srcObject = this.camera;
    previa.muted = true;
    previa.playsInline = true;
    await previa.play().catch(() => {});

    // mistura: esquerdo = microfone, direito = referência
    const juntar = ctx.createChannelMerger(2);
    this.fonteMic = ctx.createMediaStreamSource(new MediaStream(this.camera.getAudioTracks()));
    this.fonteMic.connect(juntar, 0, 0);
    this.referencia = ctx.createGain();
    this.referencia.gain.value = 1;
    this.referencia.connect(juntar, 0, 1);
    this.destino = ctx.createMediaStreamDestination();
    this.destino.channelCount = 2;
    juntar.connect(this.destino);
  }

  iniciar(ctx: AudioContext) {
    if (!this.camera || !this.destino) throw new Error('Câmera não está aberta.');
    const formato = escolherFormato();
    const trilhas = new MediaStream([...this.camera.getVideoTracks(), ...this.destino.stream.getAudioTracks()]);
    this.gravador = new MediaRecorder(trilhas, {
      ...(formato.mime ? { mimeType: formato.mime } : {}),
      videoBitsPerSecond: 2_500_000,
      audioBitsPerSecond: 192_000,
    });
    this.pedacos = [];
    this.gravador.ondataavailable = (e) => e.data.size && this.pedacos.push(e.data);
    this.gravador.start(1000);
    this.inicioCtx = ctx.currentTime;
    this.inicioMs = performance.now();
  }

  parar(): Promise<ResultadoGravacao | null> {
    const g = this.gravador;
    if (!g || g.state === 'inactive') return Promise.resolve(null);
    return new Promise((resolver) => {
      g.onstop = () => {
        const mime = g.mimeType || 'video/mp4';
        resolver({
          video: new Blob(this.pedacos, { type: mime }),
          mime,
          extensao: mime.includes('webm') ? 'webm' : 'mp4',
          duracaoSeg: (performance.now() - this.inicioMs) / 1000,
          inicioCtx: this.inicioCtx,
        });
        this.gravador = null;
      };
      g.stop();
    });
  }

  fechar() {
    if (this.gravador && this.gravador.state !== 'inactive') this.gravador.stop();
    this.gravador = null;
    this.camera?.getTracks().forEach((t) => t.stop());
    this.camera = null;
    this.fonteMic?.disconnect();
    this.referencia?.disconnect();
    this.fonteMic = null;
    this.referencia = null;
    this.destino = null;
  }
}

/** Salva/compartilha: no iPhone abre a folha de compartilhar (Salvar em Arquivos, AirDrop...). */
export async function compartilhar(arquivos: File[]): Promise<'compartilhado' | 'baixado' | 'cancelado'> {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.share && nav.canShare?.({ files: arquivos })) {
    try {
      await nav.share({ files: arquivos, title: 'Gravação de bateria' });
      return 'compartilhado';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelado';
    }
  }
  for (const f of arquivos) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  return 'baixado';
}
