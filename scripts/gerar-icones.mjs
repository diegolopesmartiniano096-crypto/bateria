// Gera os ícones PNG do app sem dependências (encoder PNG mínimo).
// Desenho: fundo quase preto, pele de tambor em anel azul, caixa de seleção estilo Figma.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const AZUL = [0x4d, 0x87, 0xfd];
const FUNDO = [0x04, 0x04, 0x04];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(tipo, dados) {
  const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
  const td = Buffer.concat([Buffer.from(tipo), dados]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgb) {
  const linhas = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    linhas[y * (w * 3 + 1)] = 0;
    rgb.copy(linhas, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(linhas)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// cobertura (0..1) de um ponto em coordenadas normalizadas 0..1
function cor(x, y) {
  const cx = 0.5, cy = 0.5;
  const d = Math.hypot(x - cx, y - cy);
  // brilho suave azul no centro
  let c = FUNDO.map((v, i) => v + (AZUL[i] - v) * Math.max(0, 0.18 - d * 0.35));
  // pele do tambor: anel
  if (d > 0.27 && d < 0.32) c = AZUL;
  // ponto central (onde a baqueta bate)
  if (d < 0.06) c = [0xf2, 0xf2, 0xf2];
  // caixa de seleção: borda fina
  const m = 0.14, e = 0.012;
  const dentro = x > m && x < 1 - m && y > m && y < 1 - m;
  const naBorda = dentro && (x < m + e || x > 1 - m - e || y < m + e || y > 1 - m - e);
  if (naBorda) c = AZUL;
  // bolinhas nos cantos (canto sup. esquerdo e inf. direito)
  for (const [px, py] of [[m, m], [1 - m, 1 - m]]) {
    const dp = Math.hypot(x - px, y - py);
    if (dp < 0.04) c = [0xff, 0xff, 0xff];
    if (dp < 0.032) c = AZUL;
  }
  return c;
}

function desenhar(tam) {
  const ss = 4; // superamostragem para suavizar bordas
  const buf = Buffer.alloc(tam * tam * 3);
  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const soma = [0, 0, 0];
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = cor((x + (sx + 0.5) / ss) / tam, (y + (sy + 0.5) / ss) / tam);
        soma[0] += c[0]; soma[1] += c[1]; soma[2] += c[2];
      }
      const i = (y * tam + x) * 3;
      buf[i] = Math.round(soma[0] / (ss * ss));
      buf[i + 1] = Math.round(soma[1] / (ss * ss));
      buf[i + 2] = Math.round(soma[2] / (ss * ss));
    }
  }
  return png(tam, tam, buf);
}

mkdirSync('public/icones', { recursive: true });
for (const [nome, tam] of [['icone-192.png', 192], ['icone-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(`public/icones/${nome}`, desenhar(tam));
  console.log('ok', nome);
}
