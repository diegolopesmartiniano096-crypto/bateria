"""Gera uma tablatura de bateria (para importar no app) a partir de um arquivo de áudio seu.

Uso (com o ambiente de transcrição):
    C:/Users/Diego/.bateria-venv/Scripts/python.exe scripts/tablatura_de_audio.py "musicas/Give It Away.mp3" ^
        --nome "Give It Away" --artista "Red Hot Chili Peppers"
Opções:
    --inicio 30 --fim 75   só um trecho (em segundos)
    --sem-separar          pula a separação da bateria (mais rápido, pior resultado)

Como funciona:
  1. Demucs separa a bateria do resto da música.
  2. librosa acha as batidas (tempo) e a grade de semicolcheias.
  3. Em cada semicolcheia, mede a energia em 3 faixas: grave (bumbo), médio (caixa), agudo (chimbal/prato).
  4. Monta "Música inteira" e os grooves que mais se repetem.

Limites: identifica bem bumbo, caixa e chimbal; tons e ride não são separados
(o agudo vira chimbal, o agudo longo e forte no começo do compasso vira prato). Viradas saem aproximadas.
Resultado: musicas/<nome>.tablatura.json -> no app, Músicas > Importar tablatura.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

import librosa
import numpy as np

TAXA = 44100


def carregar(caminho: Path, inicio: float | None, fim: float | None) -> np.ndarray:
    cmd = ['ffmpeg', '-v', 'error']
    if inicio:
        cmd += ['-ss', str(inicio)]
    if fim:
        cmd += ['-to', str(fim)] if not inicio else ['-t', str(fim - inicio)]
    cmd += ['-i', str(caminho), '-ac', '2', '-ar', str(TAXA), '-f', 'f32le', '-']
    bruto = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(bruto, dtype=np.float32).reshape(-1, 2).T.copy()


def separar_bateria(audio: np.ndarray) -> np.ndarray:
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    print('Separando a bateria (Demucs)… pode levar 1 a 3 minutos.', flush=True)
    modelo = get_model('htdemucs')
    modelo.eval()
    x = torch.from_numpy(audio)
    ref = x.mean(0)
    x = (x - ref.mean()) / (ref.std() + 1e-8)
    with torch.no_grad():
        fontes = apply_model(modelo, x[None], device='cuda' if torch.cuda.is_available() else 'cpu', progress=True, overlap=0.25)[0]
    fontes = fontes * (ref.std() + 1e-8) + ref.mean()
    return fontes[modelo.sources.index('drums')].numpy()


def envelopes(bateria_mono: np.ndarray, salto: int):
    """Força de ataque (onset) em 3 faixas de frequência."""
    S = np.abs(librosa.stft(bateria_mono, n_fft=2048, hop_length=salto))
    freqs = librosa.fft_frequencies(sr=TAXA, n_fft=2048)
    # compressão log1p (como no onset_strength): mede quanto a faixa CRESCEU em energia de verdade,
    # sem exagerar faixas quase vazias (o fluxo em dB transformava vazamento baixo em ataque)
    C = np.log1p(100 * S / (S.max() + 1e-9))

    def faixa(f0, f1):
        sel = (freqs >= f0) & (freqs < f1)
        fluxo = np.maximum(0, np.diff(C[sel], axis=1, prepend=C[sel][:, :1])).sum(axis=0)
        e = librosa.amplitude_to_db(S[sel].sum(axis=0) + 1e-6)
        return fluxo, e

    grave, e_grave = faixa(30, 120)
    medio, e_medio = faixa(180, 4000)
    agudo, e_agudo = faixa(6000, 16000)
    return {'grave': grave, 'medio': medio, 'agudo': agudo}, {'grave': e_grave, 'medio': e_medio, 'agudo': e_agudo}


def grade_semicolcheias(batidas: np.ndarray) -> np.ndarray:
    pontos = []
    for a, b in zip(batidas[:-1], batidas[1:]):
        for k in range(4):
            pontos.append(a + (b - a) * k / 4)
    return np.array(pontos)


def picos_na_grade(env: np.ndarray, quadros_grade: np.ndarray, janela: int) -> np.ndarray:
    v = np.zeros(len(quadros_grade))
    for i, q in enumerate(quadros_grade):
        a, b = max(0, q - janela), min(len(env), q + janela + 1)
        v[i] = env[a:b].max() if b > a else 0
    return v


def normalizar(v: np.ndarray) -> np.ndarray:
    ref = np.percentile(v[v > 0], 95) if np.any(v > 0) else 1
    return np.clip(v / (ref + 1e-9), 0, 1.5)


def transcrever(audio: np.ndarray, separar: bool):
    mix = audio.mean(0)
    bateria = separar_bateria(audio).mean(0) if separar else mix
    salto = 256
    tempo, batidas_q = librosa.beat.beat_track(y=bateria if separar else mix, sr=TAXA, hop_length=salto, tightness=120, units='frames')
    batidas = librosa.frames_to_time(batidas_q, sr=TAXA, hop_length=salto)
    if len(batidas) < 9:
        sys.exit('Não achei batidas suficientes; use um trecho maior.')
    bpm = float(60 / np.median(np.diff(batidas)))

    env, nivel = envelopes(bateria, salto)
    grade_t = grade_semicolcheias(batidas)
    grade_q = librosa.time_to_frames(grade_t, sr=TAXA, hop_length=salto)
    janela = max(1, int(0.035 * TAXA / salto))
    forca = {k: normalizar(picos_na_grade(v, grade_q, janela)) for k, v in env.items()}

    # prato: agudo forte que continua soando ~300 ms depois
    dur = int(0.3 * TAXA / salto)
    sustento = np.array([
        nivel['agudo'][min(len(nivel['agudo']) - 1, q + dur)] - nivel['agudo'][max(0, q - 2)] for q in grade_q
    ])

    n = len(grade_t)
    notas = {p: [''] * n for p in ('prato', 'chimbal', 'caixa', 'bumbo')}
    caixa_forte = np.zeros(n, dtype=bool)
    for i in range(n):
        fb, fm, fa = forca['grave'][i], forca['medio'][i], forca['agudo'][i]
        # o bumbo vaza no médio (~30% da força dele) e a caixa vaza no grave (~60%)
        medio = fm - 0.3 * fb
        if medio > 0.5:
            notas['caixa'][i] = 'O' if medio > 0.85 else 'o'
            caixa_forte[i] = True
        elif medio > 0.15 and fb < 0.3:
            notas['caixa'][i] = 'g'
        if fb > 0.42 and not (caixa_forte[i] and fb < 0.7 * fm):
            notas['bumbo'][i] = 'o'
        if fa > 0.6 and sustento[i] > -8:  # prato: ataque agudo que continua soando
            notas['prato'][i] = 'X'
        elif fa > 0.32 and fa > 2.5 * max(medio, 0):
            notas['chimbal'][i] = 'x'
    # com a caixa tocando, o agudo dela esconde o chimbal: segue o padrão dos vizinhos
    for i in np.flatnonzero(caixa_forte):
        if not notas['prato'][i] and forca['agudo'][i] > 0.32:
            viz = [notas['chimbal'][j] for j in (i - 2, i + 2) if 0 <= j < n]
            if viz and all(viz):
                notas['chimbal'][i] = 'x'

    # onde começa o compasso: fase com mais bumbo no 1 e caixa no 2 e no 4
    melhor, fase = -1.0, 0
    for f in range(4):
        pont = 0.0
        for b in range(f, len(batidas) - 1, 1):
            i = b * 4
            if i >= n:
                break
            lugar = (b - f) % 4
            if lugar == 0:
                pont += forca['grave'][i] + 0.5 * forca['agudo'][i]
            elif lugar in (1, 3):
                pont += forca['medio'][i]
        if pont > melhor:
            melhor, fase = pont, f
    return bpm, grade_t, notas, fase * 4


def montar_compassos(notas: dict, inicio: int) -> list[dict]:
    n = len(next(iter(notas.values())))
    compassos = []
    for a in range(inicio, n - 15, 16):
        c = {}
        for peca, lista in notas.items():
            trecho = [t or '-' for t in lista[a : a + 16]]
            if any(t != '-' for t in trecho):
                c[peca] = ' | '.join(' '.join(trecho[k : k + 4]) for k in range(0, 16, 4))
        # compasso vazio fica (pausa na música): a sincronia com o Spotify conta todos
        compassos.append({'notas': c})
    return compassos


def assinatura(c: dict) -> str:
    # ignora acentos/ghost na comparação de grooves
    return json.dumps({k: v.lower().replace('g', '-') for k, v in sorted(c['notas'].items()) if k != 'prato'})


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('audio')
    ap.add_argument('--nome', required=True)
    ap.add_argument('--artista', default='')
    ap.add_argument('--inicio', type=float)
    ap.add_argument('--fim', type=float)
    ap.add_argument('--sem-separar', action='store_true')
    ap.add_argument('--saida', help='arquivo de saída (.json)')
    a = ap.parse_args()

    caminho = Path(a.audio)
    audio = carregar(caminho, a.inicio, a.fim)
    bpm, grade_t, notas, inicio = transcrever(audio, not a.sem_separar)
    compassos = montar_compassos(notas, inicio)
    # início de cada compasso no áudio original (segundos), para seguir o Spotify
    desloc = a.inicio or 0.0
    inicios = [round(float(grade_t[k]) + desloc, 3) for k in range(inicio, len(grade_t) - 15, 16)]
    # e o começo do compasso seguinte ao último, para saber a duração dele
    if inicios:
        fim = inicio + 16 * len(inicios)
        inicios.append(round(float(grade_t[fim]) + desloc, 3) if fim < len(grade_t) else round(inicios[-1] + (inicios[-1] - inicios[-2] if len(inicios) > 1 else 2.0), 3))
    if not any(c['notas'] for c in compassos):
        sys.exit('Não achei notas de bateria.')
    bpm_int = int(round(bpm))

    contagem = Counter(assinatura(c) for c in compassos if c['notas'])
    exercicios = [{
        'id': 'inteira', 'nome': 'Música inteira', 'bpm': bpm_int,
        'descricao': f'{len(compassos)} compassos transcritos do áudio (aproximado).',
        'compassos': compassos,
        'sincronia': {'inicios': inicios},
    }]
    for k, (sig, qtd) in enumerate(contagem.most_common(3)):
        if qtd < 3:
            break
        modelo = next(c for c in compassos if assinatura(c) == sig)
        exercicios.append({
            'id': f'groove-{k + 1}', 'nome': 'Groove principal' if k == 0 else f'Groove {k + 1}', 'bpm': bpm_int,
            'descricao': f'Aparece {qtd} vezes na música.', 'compassos': [modelo],
        })

    saida = Path(a.saida) if a.saida else Path('musicas') / f'{a.nome}.tablatura.json'
    saida.parent.mkdir(parents=True, exist_ok=True)
    trecho = f' ({a.inicio or 0:.0f}–{a.fim:.0f} s)' if a.fim else ''
    saida.write_text(json.dumps({
        'tipo': 'tablatura-musica', 'versao': 1,
        'musica': {'nome': a.nome, 'artista': a.artista, 'bpm': bpm_int, 'origem': caminho.name + trecho},
        'exercicios': exercicios,
    }, ensure_ascii=False, indent=1), encoding='utf-8')

    print(f'\n{a.nome}: {bpm:.1f} BPM, {len(compassos)} compassos.')
    for e in exercicios[1:]:
        print(f'- {e["nome"]}: {e["descricao"]}')
        for peca, linha in e['compassos'][0]['notas'].items():
            print(f'    {peca:8s} {linha}')
    print(f'\nArquivo: {saida}\nNo iPhone: salve em Arquivos e use Músicas > Importar tablatura.')


if __name__ == '__main__':
    main()
