import {copyFile, readFile, writeFile} from 'node:fs/promises';

const pages = await Promise.all(['dist/index.html', 'dist/account.html'].map(path => readFile(path, 'utf8')));
const html = pages.join('\n');
const names = new Set([...html.matchAll(/href="\/desk-icons\.svg#([a-z-]+)"/g)].map(match => match[1]));
const symbols = [];
for (const name of names) {
  const source = await readFile('node_modules/lucide-static/icons/' + name + '.svg', 'utf8');
  const shape = source.match(/<svg\b[^>]*>([\s\S]+)<\/svg>/)[1];
  symbols.push('<symbol id="' + name + '" viewBox="0 0 24 24">' + shape + '</symbol>');
}
await writeFile('dist/desk-icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('\n') + '</svg>');
const fonts = [
  ['@fontsource-variable/inter', 'inter-latin-wght-normal.woff2'],
  ['@fontsource/instrument-serif', 'instrument-serif-latin-400-normal.woff2']
];
for (const [pkg, name] of fonts) await copyFile('node_modules/' + pkg + '/files/' + name, 'dist/' + name);
const licenses = await Promise.all([...fonts.map(([pkg]) => pkg), 'lucide-static'].map(async pkg =>
  pkg + '\n' + await readFile('node_modules/' + pkg + '/LICENSE', 'utf8')));
await writeFile('dist/desk-asset-licenses.txt', licenses.join('\n\n'));
