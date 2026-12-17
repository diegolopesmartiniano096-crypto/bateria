# Bateria — app de treino

App web instalável (PWA) para treinar bateria no iPhone: metrônomo, tablatura rolando e exemplo tocado.

## Rodar no PC

```
npm install
npm run dev
```

Espaço toca/para, setas sobem/descem o BPM.

## Exercícios

Ficam em `src/dados/exercicios/*.json`, separados do código. O formato está explicado em `src/dados/tipos.ts`.
Para criar um exercício novo, copie um existente e mude as linhas de notas.

## Gravar e analisar o treino

1. No app, abra um exercício e toque no botão vermelho (●) do topo: a câmera aparece pequena no canto.
2. Toque em **Gravar**, toque o exercício e depois **Parar**.
3. **Salvar / enviar** → Salvar em Arquivos → `OneDrive › IA trabalhos › Projetos › Bateria › gravacoes`.
4. No PC:

```
python scripts/analisar_gravacao.py --quadros 6
```

Analisa a gravação mais recente da pasta `gravacoes/` (ou passe o `.json` de uma específica) e gera
`<nome>.analise.md` e `<nome>.analise.svg` ao lado do vídeo. A pasta `gravacoes/` fica fora do Git.

O áudio gravado é estéreo: esquerdo = microfone (toques nos pads), direito = clique de referência em
todos os tempos. A referência alinha a análise mesmo com atrasos do iPhone.

## Músicas e Spotify

**Controlar o Spotify (precisa de Premium)**

1. Em https://developer.spotify.com/dashboard crie um app (Web API).
2. Em *Redirect URIs* cadastre o endereço que aparece em **Ajustes › Spotify** no app
   (`https://diegolopesmartiniano096-crypto.github.io/bateria/`).
3. Copie o *Client ID* e cole em **Ajustes › Spotify**. Na aba **Músicas**, toque numa música e em **Conectar Spotify**.

O login usa PKCE: não há senha nem segredo no app, só o Client ID (que é público).

**Tablatura a partir de um MP3 seu (no PC)**

Ambiente (uma vez): `python -m venv C:/Users/Diego/.bateria-venv` e
`pip install torch torchaudio --index-url https://download.pytorch.org/whl/cpu` + `pip install demucs librosa soundfile scipy`.

```
C:/Users/Diego/.bateria-venv/Scripts/python.exe scripts/tablatura_de_audio.py "musicas/Scar Tissue.mp3" --nome "Scar Tissue" --artista "Red Hot Chili Peppers"
```

Gera `musicas/<nome>.tablatura.json` (pasta fora do Git). No iPhone: **Músicas › Importar tablatura**.
Sai "Música inteira" e os grooves que mais se repetem. Reconhece bumbo, caixa (com ghost notes), chimbal e prato;
tons e ride ainda não. Trate como rascunho.

## Publicar

Cada push na branch `main` publica no GitHub Pages pelo workflow `.github/workflows/publicar.yml`
(no GitHub: Settings → Pages → Source: GitHub Actions).

## No iPhone

1. Abra o endereço do GitHub Pages no Safari.
2. Compartilhar → Adicionar à Tela de Início.
3. Abra pelo ícone (assim funciona offline e a tela fica acesa).
