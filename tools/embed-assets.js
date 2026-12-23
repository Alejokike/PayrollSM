// Incrusta assets/logo.* en src/assets.html como data URI (Apps Script no sirve archivos estáticos).
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'assets');
const MIME = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
// Nombre del archivo → clave en ASSETS (los no listados usan su propio nombre)
const ALIAS = { 'Logo Supermarketing': 'logo', 'Logo min': 'logoMin', 'Footer': 'footer' };
// Solo se incrustan los archivos de esta carpeta (los de assets/sin-usar no pesan en la app).
const out = {};
for (const f of fs.readdirSync(dir)) {
  const ext = path.extname(f).toLowerCase();
  const name = path.basename(f, ext);
  if (!MIME[ext]) continue;
  const buf = fs.readFileSync(path.join(dir, f));
  if (buf.length > 150 * 1024) throw new Error(f + ' pesa más de 150 KB; optimízalo.');
  out[ALIAS[name] || name] = 'data:' + MIME[ext] + ';base64,' + buf.toString('base64');
  console.log('incrustado:', f, '(' + Math.round(buf.length / 1024) + ' KB)');
}
fs.writeFileSync(path.join(__dirname, '..', 'src', 'assets.html'), '<script>const ASSETS = ' + JSON.stringify(out) + ';</script>\n');
