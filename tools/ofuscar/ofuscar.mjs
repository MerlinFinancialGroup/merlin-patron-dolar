// Genera las páginas publicadas a partir del código fuente legible (carpeta fuente/).
//   cd tools/ofuscar && npm install      (una sola vez)
//   node tools/ofuscar/ofuscar.mjs       (después de cada cambio en fuente/)
//   node tools/ofuscar/ofuscar.mjs --check   (falla si algún archivo publicado quedó desactualizado)
// Qué archivos procesa: tools/ofuscar/archivos.json  →  [{ "fuente": "fuente/x.html", "destino": "x.html" }]
// En el HTML se ofusca cada <script> sin src (salvo los marcados con data-no-ofuscar) y se quitan los
// comentarios del HTML y del CSS. Los .js se ofuscan enteros. La salida es siempre la misma para la misma
// fuente (semilla fija), así el --check sirve para detectar si alguien editó el publicado y no la fuente.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const JavaScriptObfuscator = require('javascript-obfuscator');

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
const CHECK = process.argv.includes('--check');

// Ofuscación media: nombres y textos ilegibles, sin reordenar la lógica (los gráficos en vivo no se frenan)
const OPCIONES = {
  compact: true,
  seed: 20261024,
  target: 'browser',
  renameGlobals: false,            // el HTML llama funciones globales desde onclick="..."
  identifierNamesGenerator: 'hexadecimal',
  stringArray: true,
  stringArrayThreshold: 0.75,
  stringArrayEncoding: ['base64'],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  stringArrayWrappersCount: 1,
  stringArrayWrappersType: 'variable',
  splitStrings: false,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  selfDefending: false,
  debugProtection: false,
  disableConsoleOutput: false,
  transformObjectKeys: false,
  numbersToExpressions: false,
  simplify: true,
  unicodeEscapeSequence: false,
};

// Cada bloque lleva un prefijo propio en sus funciones auxiliares globales: si dos <script> de la misma página
// (o una página y la plantilla del gráfico) usaran el mismo nombre, uno pisaría al otro.
let nBloque = 0, archivoActual = '';
function prefijo() {
  let h = 0; for (const c of archivoActual) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 'm' + (h % 46656).toString(36) + (nBloque++).toString(36) + '_';
}
function ofuscarJs(codigo, modulo) {
  if (!codigo.trim()) return codigo;
  return JavaScriptObfuscator.obfuscate(codigo, { ...OPCIONES, identifiersPrefix: prefijo(), sourceType: modulo ? 'module' : 'script' }).getObfuscatedCode();
}

const ES_JS = t => !t || /^(text|application)\/(javascript|ecmascript)$/i.test(t) || /^module$/i.test(t);

function procesarHtml(html) {
  // Se separa en trozos: <script>…</script>, <style>…</style> y el resto
  const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  let salida = '', ultimo = 0, m;
  const resto = s => s.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
  while ((m = re.exec(html))) {
    salida += resto(html.slice(ultimo, m.index));
    const [todo, tag, attrs, cuerpo] = m;
    if (tag.toLowerCase() === 'style') {
      salida += `<style${attrs}>${cuerpo.replace(/\/\*[\s\S]*?\*\//g, '')}</style>`;
    } else {
      const tipo = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
      const conSrc = /\bsrc\s*=/i.test(attrs);
      if (/\bdata-no-ofuscar\b/i.test(attrs)) {
        salida += `<script${attrs.replace(/\s*\bdata-no-ofuscar\b(="[^"]*")?/i, '')}>${cuerpo}</script>`;
      } else if (conSrc || !ES_JS(tipo)) {
        salida += todo;
      } else {
        salida += `<script${attrs}>${ofuscarJs(cuerpo, /^module$/i.test(tipo || ''))}</script>`;
      }
    }
    ultimo = m.index + todo.length;
  }
  return salida + resto(html.slice(ultimo));
}

const lista = JSON.parse(fs.readFileSync(path.join(AQUI, 'archivos.json'), 'utf8'));
let desactualizados = 0;
for (const { fuente, destino } of lista) {
  archivoActual = destino; nBloque = 0;
  const src = fs.readFileSync(path.join(RAIZ, fuente), 'utf8');
  const out = /\.html?$/i.test(fuente) ? procesarHtml(src) : ofuscarJs(src, /\.mjs$/i.test(fuente));
  const dst = path.join(RAIZ, destino);
  if (CHECK) {
    const actual = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
    if (actual !== out) { console.log('DESACTUALIZADO', destino); desactualizados++; }
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, out);
    console.log(`${destino}  ${Math.round(src.length / 1024)} KB → ${Math.round(out.length / 1024)} KB`);
  }
}
if (CHECK) { console.log(desactualizados ? `${desactualizados} archivo(s) sin regenerar` : 'todo al día'); process.exit(desactualizados ? 1 : 0); }
