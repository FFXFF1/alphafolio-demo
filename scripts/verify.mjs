import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const publicFile = (name) => new URL(`../public/${name}`, import.meta.url);
const read = (name) => readFileSync(publicFile(name), 'utf8');
const data = read('data.js');
const snapshot = data.split(/\r?\n/).find((line) => line.startsWith('window.FOLIO_MARKET_SNAPSHOT = '));

assert.equal(
  createHash('sha256').update(snapshot).digest('hex'),
  'bef6fcd50344b92e2997fa24a5e510bb000836cf123976629be36b8da7ee947a',
  'The original market snapshot and daily bars must stay intact',
);

const files = ['data.js', 'views.js', 'app.js', 'mobile.js', 'architecture.js'];
for (const name of files) {
  const syntax = spawnSync(process.execPath, ['--check', fileURLToPath(publicFile(name))], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, `${name}: ${syntax.stderr || syntax.error || 'syntax check failed'}`);
  assert.doesNotMatch(read(name), /\bhelson(?:\.top)?\b|pi native|ainativecrm|opendot/i);
}

const saved = new Map();
const window = {};
vm.runInNewContext(data, { window, localStorage: { getItem: (key) => saved.get(key) } });
const state = window.createInitialFolioState();
assert.equal(Object.keys(window.FOLIO_MARKET_SNAPSHOT.equities).length, 8);
assert.equal(window.FOLIO_COPILOT_SCENARIOS.length, 6);
assert.equal(window.FOLIO_DEMO_STORAGE_KEY, 'alphafolio_demo_state_v1');
assert.equal(state.copilotTurns[0].prompt, window.FOLIO_COPILOT_SCENARIOS[0].prompt);
saved.set('folio_static_demo_state_v2', JSON.stringify({ ...state, cashUsd: 1234, theme: 'dark', yahooSourceMode: 'live' }));
const migrated = window.loadFolioDemoState();
assert.equal(migrated.cashUsd, 1234);
assert.equal(migrated.theme, 'dark');
assert.equal(migrated.yahooSourceMode, 'snapshot');
assert.equal(migrated.yahooLastSync, window.FOLIO_MARKET_SNAPSHOT.fetchedAt);
saved.set(window.FOLIO_DEMO_STORAGE_KEY, JSON.stringify({ ...state, cashUsd: 4321 }));
assert.equal(window.loadFolioDemoState().cashUsd, 4321);
saved.set(window.FOLIO_DEMO_STORAGE_KEY, '{');
assert.equal(window.loadFolioDemoState().cashUsd, 1234);

for (const name of ['index.html', 'mobile.html', 'about.html']) {
  const html = read(name);
  assert.match(html, /<title>AlphaFolio/);
  assert.match(html, /name="description"/);
  assert.match(html, /rel="icon"[^>]+href="brand\.svg"/);
  assert.match(html, /href="architecture\.css"/, `${name} must include the architecture theme`);
  assert.match(html, /src="architecture\.js"/, `${name} must load the architecture guide`);
  assert.doesNotMatch(html, /\bhelson(?:\.top)?\b|pi native|ainativecrm|opendot|(?:src|href)="https?:/i);
}
assert.match(read('about.html'), /id="architecture"/);
assert.doesNotMatch(read('about.html'), /class="data-notes"/);
assert.match(read('index.html'), /data-architecture-welcome/);
assert.match(read('mobile.html'), /data-architecture-welcome/);
for (const name of ['app.js', 'mobile.js']) assert.match(read(name), /data-architecture-open/);
assert.doesNotMatch(read('architecture.css'), /@import|url\(['"]?https?:/i);
for (const name of ['styles.css', 'mobile.css', 'about.css']) {
  const css = read(name);
  assert.match(css, /--accent: #a63e22/);
  assert.match(css, /--accent: #ffad86/);
  assert.doesNotMatch(css, /@import|url\(['"]?https?:/i);
}
assert.match(read('brand.svg'), /<svg\b/);
assert.match(read('about.html'), /fyx/);
console.log('AlphaFolio static checks passed: JavaScript, branding, fixture integrity, and legacy state.');
