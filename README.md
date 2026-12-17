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

## Publicar

Cada push na branch `main` publica no GitHub Pages pelo workflow `.github/workflows/publicar.yml`
(no GitHub: Settings → Pages → Source: GitHub Actions).

## No iPhone

1. Abra o endereço do GitHub Pages no Safari.
2. Compartilhar → Adicionar à Tela de Início.
3. Abra pelo ícone (assim funciona offline e a tela fica acesa).
