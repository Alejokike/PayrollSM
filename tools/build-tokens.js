// Importa los design tokens de design/tokens.json y reescribe el bloque :root de src/styles.html.
// Uso: npm run tokens
// Formatos aceptados (se pueden mezclar):
//   plano:        { "brand": "#024B71", "sp-1": ".25rem" }
//   anidado:      { "slate": { "100": "#F1F5F9" } }          → --slate-100
//   con valor:    { "brand": { "value": "#024B71" } }        (Tokens Studio; también "$value" del estándar W3C)
// Los nombres con "/" o "." se convierten en "-". Cada token se vuelve una variable CSS: --nombre.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TOKENS = path.join(ROOT, 'design', 'tokens.json');
const STYLES = path.join(ROOT, 'src', 'styles.html');
// Los tokens de tokens.json pueden apuntar a los de Tokens Studio con referencias: "{color.slate.300}".
// Los conjuntos de Tokens Studio se leen según design/$metadata.json (tokenSetOrder), p. ej. TailwindCSS/Default.json.
const DESIGN = path.join(ROOT, 'design');
function loadSets() {
  let order = [];
  try { order = JSON.parse(fs.readFileSync(path.join(DESIGN, '$metadata.json'), 'utf8')).tokenSetOrder || []; } catch (e) { /* sin metadata */ }
  const tree = {};
  for (const name of order) {
    const f = path.join(DESIGN, name + '.json');
    if (!fs.existsSync(f)) continue;
    Object.assign(tree, JSON.parse(fs.readFileSync(f, 'utf8')));
  }
  return tree;
}
const SETS = loadSets();
function lookup(ref) {
  let n = SETS;
  for (const k of ref.split('.')) { n = n && n[k]; }
  const v = n && (n.$value !== undefined ? n.$value : n.value);
  if (v === undefined) throw new Error('Referencia sin resolver: {' + ref + '}');
  return { value: v, spacing: ref.split('.')[0] === 'spacing' };
}
function resolve(value) {
  const m = /^\{([^{}]+)\}$/.exec(value);
  if (!m) return value;
  const { value: v, spacing } = lookup(m[1]);
  if (typeof v === 'number') return spacing ? (v === 0 ? '0' : v / 16 + 'rem') : v + 'px';
  return String(v);
}

const START = '/* tokens:start';
const END = '/* tokens:end */';

function flatten(node, prefix, out) {
  if (node && typeof node === 'object') {
    const v = node.$value !== undefined ? node.$value : node.value;
    if (typeof v === 'string' || typeof v === 'number') { out.push([prefix, String(v)]); return; }
    for (const [k, child] of Object.entries(node)) {
      if (k.startsWith('$')) continue; // $type, $description…
      flatten(child, prefix ? prefix + '-' + k : k, out);
    }
  } else if (typeof node === 'string' || typeof node === 'number') out.push([prefix, String(node)]);
}

const raw = JSON.parse(fs.readFileSync(TOKENS, 'utf8'));
const list = [];
flatten(raw, '', list);
if (!list.length) throw new Error('design/tokens.json no tiene tokens.');

const vars = list.map(([name, value]) => {
  const n = name.toLowerCase().replace(/[\/.\s_]+/g, '-');
  if (!/^[a-z0-9-]+$/.test(n)) throw new Error('Nombre de token no válido: ' + name);
  if (/[;<>]/.test(value) || (/[{}]/.test(value) && !/^\{[^{}]+\}$/.test(value))) throw new Error('Valor no válido en ' + name + ': ' + value);
  return '    --' + n + ': ' + resolve(value) + ';';
});

let css = fs.readFileSync(STYLES, 'utf8');
const crlf = css.includes('\r\n');
css = css.replace(/\r\n/g, '\n');
const i = css.indexOf(START);
const j = css.indexOf(END);
if (i < 0 || j < 0 || j < i) throw new Error('Faltan los marcadores tokens:start / tokens:end en src/styles.html.');
const headerEnd = css.indexOf('*/', i) + 2;
css = css.slice(0, headerEnd) + '\n' + vars.join('\n') + '\n    ' + css.slice(j);
fs.writeFileSync(STYLES, crlf ? css.replace(/\n/g, '\r\n') : css);
console.log(list.length + ' tokens escritos en src/styles.html');
