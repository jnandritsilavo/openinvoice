'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');
const lire = (nom) => fs.readFileSync(path.join(racine, nom), 'utf8');

test('la page et le mode hors ligne citent des fichiers qui existent', () => {
  const html = lire('index.html');
  const cites = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(cites.includes('app.js') && cites.includes('openinvoice.js') && cites.includes('ariary-lettres.js'));
  for (const f of cites) assert.ok(fs.existsSync(path.join(racine, f)), f + ' manque');

  const sw = lire('sw.js');
  const caches = [...sw.matchAll(/'([^']+\.[a-z]+)'/g)].map((m) => m[1]);
  for (const f of cites) assert.ok(caches.includes(f), f + ' absent du cache hors ligne');
  for (const f of caches) assert.ok(fs.existsSync(path.join(racine, f)), f + ' manque');

  const manifeste = JSON.parse(lire('manifest.webmanifest'));
  for (const icone of manifeste.icons) assert.ok(fs.existsSync(path.join(racine, icone.src)), icone.src + ' manque');
});

test('chaque identifiant utilisé par app.js existe dans la page', () => {
  const html = lire('index.html');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const app = lire('app.js');
  const utilises = new Set([...app.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]));
  const crees = new Set(['legende-graphique']);
  for (const id of utilises) assert.ok(ids.has(id) || crees.has(id), '#' + id + ' absent de index.html');
});
