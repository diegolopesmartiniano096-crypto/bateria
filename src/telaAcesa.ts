// Mantém a tela acesa durante o treino (Screen Wake Lock API; precisa de HTTPS).
type Trava = { release: () => Promise<void>; addEventListener: (t: string, cb: () => void) => void };

let trava: Trava | null = null;
let querAcesa = false;

async function pedir() {
  const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Trava> } }).wakeLock;
  if (!wl || trava) return;
  try {
    trava = await wl.request('screen');
    trava.addEventListener('release', () => { trava = null; });
  } catch {
    trava = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (querAcesa && document.visibilityState === 'visible') pedir();
});

export function manterTelaAcesa(ligar: boolean) {
  querAcesa = ligar;
  if (ligar) pedir();
  else if (trava) {
    trava.release().catch(() => {});
    trava = null;
  }
}

export function telaAcesaDisponivel(): boolean {
  return 'wakeLock' in navigator;
}
