// Controle do Spotify pela Web API (login PKCE, sem senha nem segredo guardado no app).
// O som continua saindo do app do Spotify; aqui só mandamos tocar, pausar, avançar e repetir.
// Controlar a reprodução exige Spotify Premium (regra do Spotify).

const CHAVE = 'bateria.spotify.v1';
const ESCOPOS = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const API = 'https://api.spotify.com/v1';

interface Guardado {
  clientId: string;
  token?: string;
  refresh?: string;
  expira?: number;
}

export interface Faixa {
  id: string;
  uri: string;
  nome: string;
  artistas: string;
  duracaoMs: number;
  capa?: string;
}

export interface Estado {
  tocando: boolean;
  progressoMs: number;
  /** performance.now() de quando o progresso foi lido */
  lidoEm: number;
  faixa: Faixa | null;
  dispositivo?: string;
}

export class ErroSpotify extends Error {}

function ler(): Guardado {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) || '{}');
  } catch {
    return { clientId: '' };
  }
}
function gravar(g: Guardado) {
  localStorage.setItem(CHAVE, JSON.stringify(g));
}

/** Endereço de retorno: precisa ser cadastrado igualzinho no app do Spotify. */
export function enderecoRetorno(): string {
  return location.origin + location.pathname.replace(/index\.html$/, '');
}

export function clientId(): string {
  return ler().clientId || '';
}
export function definirClientId(id: string) {
  const g = ler();
  if (g.clientId !== id.trim()) gravar({ clientId: id.trim() });
}
export function conectado(): boolean {
  return !!ler().refresh;
}
export function desconectar() {
  gravar({ clientId: clientId() });
}

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function entrar() {
  const id = clientId();
  if (!id) throw new ErroSpotify('Cole o Client ID do Spotify em Ajustes primeiro.');
  const verificador = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const desafio = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador)));
  const estado = base64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem('bateria.spotify.pkce', JSON.stringify({ verificador, estado }));
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: id,
    scope: ESCOPOS,
    code_challenge_method: 'S256',
    code_challenge: desafio,
    redirect_uri: enderecoRetorno(),
    state: estado,
  });
  location.href = `https://accounts.spotify.com/authorize?${q}`;
}

async function pedirToken(corpo: Record<string, string>) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(corpo),
  });
  if (!r.ok) throw new ErroSpotify('O Spotify recusou o login. Confira o Client ID e o endereço de retorno.');
  const j = await r.json();
  const g = ler();
  g.token = j.access_token;
  if (j.refresh_token) g.refresh = j.refresh_token;
  g.expira = Date.now() + (j.expires_in - 60) * 1000;
  gravar(g);
}

/** Chamar ao abrir o app: termina o login se o Spotify acabou de devolver o usuário. */
export async function tratarRetorno(): Promise<'conectou' | 'erro' | null> {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return null;
  const salvo = JSON.parse(sessionStorage.getItem('bateria.spotify.pkce') || 'null');
  history.replaceState(null, '', enderecoRetorno());
  sessionStorage.removeItem('bateria.spotify.pkce');
  if (p.has('error') || !salvo || p.get('state') !== salvo.estado) return 'erro';
  try {
    await pedirToken({
      grant_type: 'authorization_code',
      code: p.get('code')!,
      redirect_uri: enderecoRetorno(),
      client_id: clientId(),
      code_verifier: salvo.verificador,
    });
    return 'conectou';
  } catch {
    return 'erro';
  }
}

async function token(): Promise<string> {
  const g = ler();
  if (!g.refresh) throw new ErroSpotify('Conecte o Spotify primeiro.');
  if (!g.token || !g.expira || Date.now() > g.expira) {
    await pedirToken({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.clientId });
  }
  return ler().token!;
}

async function api<T = unknown>(metodo: string, caminho: string, corpo?: unknown, tentativa = 0): Promise<T | null> {
  const r = await fetch(API + caminho, {
    method: metodo,
    headers: { Authorization: `Bearer ${await token()}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  if (r.status === 401 && tentativa === 0) {
    const g = ler();
    g.expira = 0;
    gravar(g);
    return api(metodo, caminho, corpo, 1);
  }
  if (r.status === 204 || r.status === 202) return null;
  if (r.status === 429) throw new ErroSpotify('O Spotify pediu para esperar um pouco. Tente de novo em alguns segundos.');
  if (!r.ok) {
    let motivo = '';
    try {
      const j = await r.json();
      motivo = j?.error?.reason || j?.error?.message || '';
    } catch {
      /* sem corpo */
    }
    if (motivo === 'PREMIUM_REQUIRED' || r.status === 403)
      throw new ErroSpotify('Controlar a reprodução exige Spotify Premium.');
    if (motivo === 'NO_ACTIVE_DEVICE' || r.status === 404)
      throw new ErroSpotify('Abra o app do Spotify no iPhone, toque qualquer música um segundo e volte aqui.');
    throw new ErroSpotify(`Spotify: ${motivo || r.status}`);
  }
  const texto = await r.text();
  return texto ? (JSON.parse(texto) as T) : null;
}

interface FaixaApi {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  artists: { name: string }[];
  album?: { images?: { url: string; width: number }[] };
}

function converter(t: FaixaApi): Faixa {
  const imgs = t.album?.images ?? [];
  const capa = imgs.find((i) => i.width >= 250 && i.width <= 700)?.url ?? imgs[0]?.url;
  return { id: t.id, uri: t.uri, nome: t.name, artistas: t.artists.map((a) => a.name).join(', '), duracaoMs: t.duration_ms, capa };
}

export async function buscar(nome: string, artista?: string): Promise<Faixa[]> {
  const q = artista ? `track:${nome} artist:${artista}` : nome;
  const j = await api<{ tracks: { items: FaixaApi[] } }>('GET', `/search?type=track&limit=5&q=${encodeURIComponent(q)}`);
  const itens = j?.tracks.items ?? [];
  if (!itens.length && artista) return buscar(`${nome} ${artista}`);
  return itens.map(converter);
}

export async function estado(): Promise<Estado> {
  const j = await api<{ is_playing: boolean; progress_ms: number; item: FaixaApi | null; device?: { name: string } }>('GET', '/me/player');
  return {
    tocando: !!j?.is_playing,
    progressoMs: j?.progress_ms ?? 0,
    lidoEm: performance.now(),
    faixa: j?.item ? converter(j.item) : null,
    dispositivo: j?.device?.name,
  };
}

/** Quando nenhum aparelho está ativo, tenta usar o primeiro disponível (o iPhone). */
async function aparelho(): Promise<string> {
  const j = await api<{ devices: { id: string; is_active: boolean; type: string }[] }>('GET', '/me/player/devices');
  const lista = j?.devices ?? [];
  if (!lista.length) throw new ErroSpotify('Abra o app do Spotify no iPhone, toque qualquer música um segundo e volte aqui.');
  if (lista.some((d) => d.is_active)) return '';
  const celular = lista.find((d) => d.type === 'Smartphone') ?? lista[0];
  return `?device_id=${encodeURIComponent(celular.id)}`;
}

export async function tocar(uri: string, posicaoMs = 0) {
  await api('PUT', `/me/player/play${await aparelho()}`, { uris: [uri], position_ms: Math.max(0, Math.round(posicaoMs)) });
}
export async function continuar() {
  await api('PUT', `/me/player/play${await aparelho()}`);
}
export async function pausar() {
  await api('PUT', '/me/player/pause');
}
export async function irPara(ms: number) {
  await api('PUT', `/me/player/seek?position_ms=${Math.max(0, Math.round(ms))}`);
}
