// Genera src/icons.html con los Heroicons (outline 24) que usa la app. Apps Script no tiene build,
// así que el resultado se versiona. Uso: npm run icons
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'node_modules', 'heroicons', '24', 'outline');
const MAP = {
  search: 'magnifying-glass', edit: 'pencil-square', copy: 'document-duplicate', trash: 'trash',
  dots: 'ellipsis-vertical', right: 'chevron-right', down: 'chevron-down', left: 'chevron-left',
  first: 'chevron-double-left', last: 'chevron-double-right', user: 'user', users: 'user-group',
  close: 'x-mark', store: 'building-storefront', tag: 'tag', check: 'check', navOpen: 'arrow-right-start-on-rectangle', navClose: 'arrow-left-end-on-rectangle',
};
const out = {};
for (const [k, file] of Object.entries(MAP)) {
  const svg = fs.readFileSync(path.join(dir, file + '.svg'), 'utf8');
  out[k] = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s+/g, ' ').trim();
}
fs.writeFileSync(path.join(__dirname, '..', 'src', 'icons.html'),
  '<script>/* Generado por tools/build-icons.js (Heroicons, MIT). No editar a mano. */\nconst ICONS = ' + JSON.stringify(out, null, 1) + ';</script>\n');
console.log('icons.html:', Object.keys(out).length, 'iconos');
