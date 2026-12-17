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

## Publicar

Cada push na branch `main` publica no GitHub Pages pelo workflow `.github/workflows/publicar.yml`
(no GitHub: Settings → Pages → Source: GitHub Actions).

## No iPhone

1. Abra o endereço do GitHub Pages no Safari.
2. Compartilhar → Adicionar à Tela de Início.
3. Abra pelo ícone (assim funciona offline e a tela fica acesa).
