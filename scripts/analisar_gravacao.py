"""Analisa uma gravação feita na aba "Gravar" do app.

Uso:
    python scripts/analisar_gravacao.py                 # a gravação mais recente em gravacoes/
    python scripts/analisar_gravacao.py caminho.json    # uma gravação específica
    python scripts/analisar_gravacao.py ... --quadros 6 # também tira 6 quadros do vídeo

O áudio da gravação é estéreo:
    esquerdo = microfone (toques nos pads)
    direito  = clique de referência em todos os tempos (gerado pelo app)
A referência diz onde cada tempo caiu de verdade no arquivo; o microfone diz onde você tocou.
Gera <nome>.analise.md e <nome>.analise.svg ao lado do vídeo.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import median_filter
from scipy.signal import butter, sosfiltfilt

TAXA = 48000
PASTA_PADRAO = Path(__file__).resolve().parent.parent / 'gravacoes'


# ------------------------------------------------------------------ leitura

def ler_audio(video: Path) -> np.ndarray:
    """Decodifica o áudio do vídeo para float32 estéreo (amostras x 2)."""
    cmd = ['ffmpeg', '-v', 'error', '-i', str(video), '-vn', '-ac', '2', '-ar', str(TAXA), '-f', 'f32le', '-']
    bruto = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(bruto, dtype=np.float32).reshape(-1, 2)


def achar_gravacao(arg: str | None) -> tuple[Path, Path]:
    if arg:
        p = Path(arg)
        js = p if p.suffix == '.json' else p.with_suffix('.json')
    else:
        jsons = sorted(PASTA_PADRAO.glob('*.json'), key=lambda f: f.stat().st_mtime)
        if not jsons:
            sys.exit(f'Nenhuma gravação em {PASTA_PADRAO}')
        js = jsons[-1]
    info = json.loads(js.read_text(encoding='utf-8'))
    video = js.with_name(info.get('arquivoVideo', js.stem + '.mp4'))
    if not video.exists():
        candidatos = [f for f in js.parent.glob(js.stem + '.*') if f.suffix.lower() in ('.mp4', '.webm', '.mov', '.m4a')]
        if not candidatos:
            sys.exit(f'Não achei o vídeo de {js.name}')
        video = candidatos[0]
    return js, video


# ------------------------------------------------------------------ detecção de toques

def envelope(x: np.ndarray, salto: int) -> np.ndarray:
    n = len(x) // salto
    return np.sqrt((x[: n * salto].reshape(n, salto) ** 2).mean(axis=1) + 1e-12)


def picos(sinal: np.ndarray, limiar: np.ndarray | float, distancia_min: int) -> np.ndarray:
    """Índices de máximos locais acima do limiar, respeitando uma distância mínima."""
    acima = sinal > limiar
    candidatos = np.where(acima[1:-1] & (sinal[1:-1] >= sinal[:-2]) & (sinal[1:-1] > sinal[2:]))[0] + 1
    escolhidos: list[int] = []
    for i in candidatos[np.argsort(-sinal[candidatos])]:
        if all(abs(i - j) >= distancia_min for j in escolhidos):
            escolhidos.append(i)
    return np.array(sorted(escolhidos), dtype=int)


def cliques_referencia(direito: np.ndarray) -> np.ndarray:
    salto = 48  # 1 ms
    env = envelope(direito, salto)
    if env.max() < 1e-3:
        return np.array([])
    idx = picos(env, env.max() * 0.25, distancia_min=90)
    # ajusta para o começo do clique (subida), não o pico
    inicio = []
    for i in idx:
        j = i
        while j > 0 and env[j - 1] > env[i] * 0.2:
            j -= 1
        inicio.append(j)
    return np.array(inicio) * salto / TAXA


def toques_microfone(esquerdo: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Instantes (s) e força relativa dos toques captados pelo microfone."""
    sos = butter(4, 60, 'highpass', fs=TAXA, output='sos')
    x = sosfiltfilt(sos, esquerdo.astype(np.float64))
    salto = 120  # 2,5 ms
    env = envelope(x, salto)
    loge = np.log10(env + 1e-6)
    fluxo = np.maximum(0, np.diff(loge, prepend=loge[0]))
    fluxo = np.convolve(fluxo, np.ones(3) / 3, mode='same')
    # limiar adaptativo: mediana local + margem
    janela = int(1.0 * TAXA / salto)
    mediana = median_filter(fluxo, size=janela, mode='nearest')
    desvio = np.median(np.abs(fluxo - np.median(fluxo))) + 1e-6
    limiar = mediana + 6 * desvio
    # exige também volume mínimo (ignora ruído de fundo)
    piso = np.percentile(env, 30) * 2.5
    idx = picos(fluxo, limiar, distancia_min=int(0.045 * TAXA / salto))
    idx = idx[env[np.minimum(idx + 4, len(env) - 1)] > piso]
    forca = env[np.minimum(idx + 4, len(env) - 1)]
    forca = forca / (forca.max() if len(forca) else 1)
    return idx * salto / TAXA, forca


# ------------------------------------------------------------------ grade esperada

def passos_compasso(c: dict) -> list[dict]:
    grade = c.get('grade') or [4, 4, 4, 4]
    total = sum(grade)
    posicoes, rotulos = [], []
    for tempo, div in enumerate(grade):
        nomes = {4: ['', 'e', '+', 'a'], 3: ['', 't', 'l'], 2: ['', '+']}.get(div, [''] * div)
        for sub in range(div):
            posicoes.append(tempo + sub / div)
            rotulos.append(str(tempo + 1) if sub == 0 else nomes[sub])
    passos = [{'pos': posicoes[i], 'rotulo': rotulos[i], 'pecas': [], 'ghost': True} for i in range(total)]
    for peca, linha in c['notas'].items():
        toks = [t for t in linha.split() if t != '|']
        for i, t in enumerate(toks[:total]):
            if t in ('-', '.'):
                continue
            passos[i]['pecas'].append(peca)
            if t not in ('g', 'G'):
                passos[i]['ghost'] = False
    return [p for p in passos if p['pecas']]


def notas_esperadas(info: dict, deslocamento: float, duracao: float) -> list[dict]:
    compassos_ex = info['exercicio']['compassos']
    prontos = [passos_compasso(c) for c in compassos_ex]
    notas = []
    for c in info['compassos']:
        if c['indice'] < 0:
            continue
        inicio = c['inicio'] + deslocamento
        if inicio + 4 * c['segPorTempo'] > duracao - 0.05:
            break
        for p in prontos[c['indice'] % len(prontos)]:
            notas.append({
                't': inicio + p['pos'] * c['segPorTempo'],
                'compasso': c['indice'] + 1,
                'rotulo': p['rotulo'],
                'pecas': p['pecas'],
                'ghost': p['ghost'],
                'spt': c['segPorTempo'],
                'sub': min(g for g in (compassos_ex[c['indice'] % len(prontos)].get('grade') or [4])),
            })
    return notas


def tempos_esperados(info: dict) -> np.ndarray:
    ts = []
    for c in info['compassos']:
        for k in range(4):
            ts.append(c['inicio'] + k * c['segPorTempo'])
    return np.array(ts)


# ------------------------------------------------------------------ comparação

def comparar(notas: list[dict], toques: np.ndarray) -> tuple[list[dict], list[float]]:
    usados = np.zeros(len(toques), dtype=bool)
    for n in notas:
        janela = min(0.12, n['spt'] / n['sub'] * 0.48)
        if len(toques) == 0:
            n['erro'] = None
            continue
        dist = np.abs(toques - n['t'])
        dist[usados] = np.inf
        i = int(np.argmin(dist))
        if dist[i] <= janela:
            usados[i] = True
            n['erro'] = (toques[i] - n['t']) * 1000
        else:
            n['erro'] = None
    if notas:
        t0, t1 = notas[0]['t'] - 0.1, notas[-1]['t'] + 0.15
        sobras = [float(t) for t, u in zip(toques, usados) if not u and t0 <= t <= t1]
    else:
        sobras = []
    return notas, sobras


# ------------------------------------------------------------------ relatório

def classificar(ms: float) -> str:
    a = abs(ms)
    if a <= 15:
        return 'no tempo'
    lado = 'adiantado' if ms < 0 else 'atrasado'
    return f'{lado}' if a <= 35 else f'bem {lado}'


def svg_grafico(notas: list[dict], media: float, caminho: Path):
    pts = [(n['t'], n['erro'] - media) for n in notas if n['erro'] is not None]
    faltas = [n['t'] for n in notas if n['erro'] is None]
    if not pts:
        return
    W, H, M = 1100, 360, 50
    t0 = min(p[0] for p in pts + [(f, 0) for f in faltas])
    t1 = max(p[0] for p in pts + [(f, 0) for f in faltas]) or 1
    lim = 60

    def x(t):
        return M + (t - t0) / max(1e-6, t1 - t0) * (W - 2 * M)

    def y(e):
        return H / 2 - max(-lim, min(lim, e)) / lim * (H / 2 - M)

    partes = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" font-family="Inter,Arial" font-size="13">',
              f'<rect width="{W}" height="{H}" fill="#040404"/>',
              f'<rect x="{M}" y="{y(15)}" width="{W - 2 * M}" height="{y(-15) - y(15)}" fill="#4D87FD" opacity="0.12"/>']
    for v in (-60, -30, 0, 30, 60):
        partes.append(f'<line x1="{M}" x2="{W - M}" y1="{y(v)}" y2="{y(v)}" stroke="#ffffff" stroke-opacity="{0.25 if v == 0 else 0.08}"/>')
        partes.append(f'<text x="{M - 8}" y="{y(v) + 4}" fill="#888" text-anchor="end">{v:+d}</text>')
    partes.append(f'<text x="{M}" y="22" fill="#ddd">ms em relação à sua média (acima = atrasado, abaixo = adiantado). Faixa azul = ±15 ms</text>')
    for t, e in pts:
        cor = '#4D87FD' if abs(e) <= 15 else '#FF9F43' if abs(e) <= 35 else '#FF4D5E'
        partes.append(f'<circle cx="{x(t):.1f}" cy="{y(e):.1f}" r="3.5" fill="{cor}"/>')
    for t in faltas:
        partes.append(f'<text x="{x(t):.1f}" y="{H - 14}" fill="#FF4D5E" text-anchor="middle">×</text>')
    partes.append('</svg>')
    caminho.write_text('\n'.join(partes), encoding='utf-8')


def analisar(js: Path, video: Path, quadros: int):
    info = json.loads(js.read_text(encoding='utf-8'))
    audio = ler_audio(video)
    duracao = len(audio) / TAXA
    esquerdo, direito = audio[:, 0], audio[:, 1]
    avisos = []

    corr = np.corrcoef(esquerdo[: TAXA * 20], direito[: TAXA * 20])[0, 1] if len(audio) > TAXA else 0
    if corr > 0.95:
        avisos.append('Os dois canais estão iguais (o arquivo virou mono). A referência pode estar misturada ao microfone.')

    # alinhamento pela referência
    cliques = cliques_referencia(direito)
    esperados = tempos_esperados(info)
    deslocamento = 0.0
    if len(cliques) >= 4:
        difs = [cliques[np.argmin(np.abs(cliques - t))] - t for t in esperados if t < duracao]
        difs = np.array(difs)
        deslocamento = float(np.median(difs))
        espalhamento = float(np.median(np.abs(difs - deslocamento)) * 1000)
        if espalhamento > 5:
            avisos.append(f'A referência ficou irregular (±{espalhamento:.0f} ms); o resultado pode ter erro.')
    else:
        avisos.append('Não achei o clique de referência no canal direito; usei só a marcação de tempo do app (menos preciso).')

    toques, _forca = toques_microfone(esquerdo)
    notas = notas_esperadas(info, deslocamento, duracao)
    # o próprio clique de referência pode vazar? não: ele só vai para o canal direito.
    notas, sobras = comparar(notas, toques)

    achadas = [n for n in notas if n['erro'] is not None]
    if not notas:
        sys.exit('A gravação terminou antes do primeiro compasso.')
    erros = np.array([n['erro'] for n in achadas]) if achadas else np.array([0.0])
    media = float(np.median(erros))
    rel = erros - media
    desvio = float(np.std(rel))
    dentro15 = float(np.mean(np.abs(rel) <= 15) * 100)
    dentro30 = float(np.mean(np.abs(rel) <= 30) * 100)

    # andamento real: inclinação entre tempo esperado e tempo tocado
    if len(achadas) > 8:
        te = np.array([n['t'] for n in achadas])
        tt = te + erros / 1000
        incl, _ = np.polyfit(te, tt, 1)
        bpm_tocado = info['bpm'] / incl
        deriva_ms_min = (incl - 1) * 60 * 1000
    else:
        bpm_tocado, deriva_ms_min = info['bpm'], 0.0

    # por compasso
    por_compasso: dict[int, list] = {}
    for n in notas:
        por_compasso.setdefault(n['compasso'], []).append(n)

    # por posição na grade e por peça (só notas de uma peça só)
    def agrupar(chave):
        g: dict[str, list[float]] = {}
        for n in achadas:
            k = chave(n)
            if k:
                g.setdefault(k, []).append(n['erro'] - media)
        return {k: (float(np.mean(v)), len(v)) for k, v in g.items() if len(v) >= 3}

    por_rotulo = agrupar(lambda n: n['rotulo'])
    por_peca = agrupar(lambda n: n['pecas'][0] if len(n['pecas']) == 1 else None)

    nome = info['exercicio']['nome']
    linhas = [
        f'# Análise: {nome} a {info["bpm"]} BPM',
        '',
        f'Gravação: `{video.name}` ({duracao:.0f} s, {len(por_compasso)} compassos analisados)',
        '',
        '## Resumo',
        '',
        f'- **Notas esperadas:** {len(notas)} · **encontradas:** {len(achadas)} · **faltaram:** {len(notas) - len(achadas)} · **toques a mais:** {len(sobras)}',
        f'- **Precisão:** {dentro15:.0f}% das notas a até ±15 ms da sua média, {dentro30:.0f}% a até ±30 ms',
        f'- **Variação (desvio padrão):** {desvio:.1f} ms',
        f'- **Andamento que você tocou:** {bpm_tocado:.1f} BPM ({"correndo" if deriva_ms_min < -20 else "arrastando" if deriva_ms_min > 20 else "estável"}, {deriva_ms_min:+.0f} ms por minuto)',
        f'- **Deslocamento geral:** {media:+.0f} ms em relação ao clique. Parte disso é o atraso do microfone do iPhone, então olhe mais a variação do que esse número.',
        '',
    ]
    if avisos:
        linhas += ['## Avisos', ''] + [f'- {a}' for a in avisos] + ['']
    if por_peca:
        linhas += ['## Por peça (em relação à sua média)', '', '| Peça | Média | Notas |', '|---|---|---|']
        for k, (m, q) in sorted(por_peca.items(), key=lambda kv: -abs(kv[1][0])):
            linhas.append(f'| {k} | {m:+.0f} ms ({classificar(m)}) | {q} |')
        linhas.append('')
    if por_rotulo:
        linhas += ['## Por posição na contagem', '', '| Posição | Média | Notas |', '|---|---|---|']
        for k, (m, q) in por_rotulo.items():
            linhas.append(f'| {k} | {m:+.0f} ms ({classificar(m)}) | {q} |')
        linhas.append('')
    linhas += ['## Compasso a compasso', '', '| Compasso | Média | Pior nota | Faltaram |', '|---|---|---|---|']
    for c, ns in por_compasso.items():
        es = [n['erro'] - media for n in ns if n['erro'] is not None]
        falt = sum(1 for n in ns if n['erro'] is None)
        if es:
            pior = max(ns, key=lambda n: abs(n['erro'] - media) if n['erro'] is not None else -1)
            linhas.append(f'| {c} | {np.mean(es):+.0f} ms | {pior["rotulo"]} ({"+".join(pior["pecas"])}) {pior["erro"] - media:+.0f} ms | {falt} |')
        else:
            linhas.append(f'| {c} | — | — | {falt} |')
    piores = sorted(achadas, key=lambda n: -abs(n['erro'] - media))[:6]
    linhas += ['', '## Momentos para revisar', '']
    for n in piores:
        linhas.append(f'- Compasso {n["compasso"]}, "{n["rotulo"]}" ({"+".join(n["pecas"])}): {n["erro"] - media:+.0f} ms, {classificar(n["erro"] - media)} (aos {n["t"]:.1f} s do vídeo)')
    faltas = [n for n in notas if n['erro'] is None][:8]
    if faltas:
        linhas += ['', '## Notas que o microfone não achou', '']
        for n in faltas:
            tipo = ' (ghost note: fraca, pode só não ter sido captada)' if n['ghost'] else ''
            linhas.append(f'- Compasso {n["compasso"]}, "{n["rotulo"]}" ({"+".join(n["pecas"])}) aos {n["t"]:.1f} s{tipo}')
    linhas += ['', '_O microfone ouve a batida nos pads, não o som da bateria: o tempo é medido com precisão, mas a peça tocada não é identificada._', '']

    saida = video.with_suffix('.analise.md')
    saida.write_text('\n'.join(linhas), encoding='utf-8')
    svg_grafico(notas, media, video.with_suffix('.analise.svg'))

    if quadros:
        pasta = video.with_name(video.stem + '_quadros')
        pasta.mkdir(exist_ok=True)
        for i in range(quadros):
            t = duracao * (i + 0.5) / quadros
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{t:.2f}', '-i', str(video), '-frames:v', '1',
                            '-vf', 'scale=960:-2', str(pasta / f'quadro_{i + 1:02d}_{t:05.1f}s.jpg')], check=False)
    print('\n'.join(linhas))
    print(f'\nRelatório: {saida}')


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    ap =argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('gravacao', nargs='?', help='arquivo .json ou vídeo da gravação')
    ap.add_argument('--quadros', type=int, default=0, help='quantos quadros do vídeo extrair para revisar a postura')
    a = ap.parse_args()
    js, video = achar_gravacao(a.gravacao)
    analisar(js, video, a.quadros)


if __name__ == '__main__':
    main()
