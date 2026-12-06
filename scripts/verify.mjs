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

const files = ['data.js', 'issuer-snapshot.js', 'intraday-snapshot.js', 'views.js', 'app.js', 'mobile.js', 'architecture.js'];
for (const name of files) {
  const syntax = spawnSync(process.execPath, ['--check', fileURLToPath(publicFile(name))], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, `${name}: ${syntax.stderr || syntax.error || 'syntax check failed'}`);
  assert.doesNotMatch(read(name), /\bhelson(?:\.top)?\b|pi native|ainativecrm|opendot/i);
}

const saved = new Map();
const window = {};
vm.runInNewContext(data, { window, localStorage: { getItem: (key) => saved.get(key) } });
const state = window.createInitialFolioState();
vm.runInNewContext(read('issuer-snapshot.js'), { window });
vm.runInNewContext(read('intraday-snapshot.js'), { window });
vm.runInNewContext(read('views.js'), { window });
const { asOf, issuers } = window.FOLIO_ISSUER_SNAPSHOT;
const market = window.FOLIO_MARKET_SNAPSHOT;
assert.deepEqual(Object.keys(issuers).sort(), Object.keys(market.equities).sort());
assert.equal(Date.parse(asOf), Math.min(...Object.values(market.equities).map(eq => eq.marketTimestamp)) * 1000);
for (const [symbol, {financials, news}] of Object.entries(issuers)) {
  assert.ok(financials.cashStart <= financials.periodEnd && financials.periodEnd <= asOf.slice(0, 10));
  for (const field of ['revenue', 'revenueYearAgo', 'operatingIncome', 'assets', 'operatingCash', 'capitalPurchases']) {
    assert.ok(Number.isFinite(financials[field]), symbol + ' ' + field);
  }
  assert.ok(news.some(item => item.kind === '业绩发布') && news.some(item => item.kind === '监管公告'));
  for (const item of [...news, ...financials.sources]) {
    assert.ok(Date.parse(item.publishedAt) <= Date.parse(asOf));
    assert.match(item.url, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/\d+\/\d+\/[\w.-]+$/);
  }
  const view = tab => window.FolioViews.render('/workspace', {...state, activeSymbol: symbol, workspaceTab: tab}, market);
  assert.ok(view('financials').includes(financials.periodEnd));
  assert.ok(news.every(item => view('news').includes(item.url)));
}
// NVDA's release reconciles nine-month FCF including principal payments; AMZN's cash outflow exceeds operating cash.
assert.match(window.FolioViews.renderIssuerDisclosure('NVDA.US', 'financials'), /1,136\.72/);
assert.match(window.FolioViews.renderIssuerDisclosure('AMZN.US', 'financials'), /-618\.29/);
assert.match(window.FolioViews.renderIssuerDisclosure('UNLISTED', 'news'), /尚未收录/);
const hk = window.FOLIO_ISSUER_SNAPSHOT.hkListing;
const intraday = window.FOLIO_INTRADAY;
assert.equal(intraday.date, asOf.slice(0, 10));
assert.deepEqual(Object.keys(intraday.series).sort(), [...Object.keys(market.equities), hk.symbol].sort());
for (const symbol of Object.keys(intraday.series)) {
  const isHk = symbol === hk.symbol;
  const eq = window.FolioViews.watchQuote(market, symbol);
  const session = intraday.sessions[isHk ? 'HK' : 'US'];
  const counts = isHk ? [331, 67, 23, 7] : [390, 78, 26, 7];
  for (const [i, period] of ['1m', '5m', '15m', '1h'].entries()) {
    const bars = window.FolioViews.chartBars(eq, period);
    assert.equal(bars.length, counts[i]);
    assert.equal(bars[0].time, '09:30');
    assert.equal(bars[0].ema6, bars[0].close);
    bars.forEach((b, idx) => {
      assert.ok(b.timestamp >= session.start && b.timestamp < session.end);
      assert.ok(!idx || b.timestamp > bars[idx - 1].timestamp);
      assert.ok(b.low > 0 && b.low <= Math.min(b.close, b.open) && Math.max(b.close, b.open) <= b.high);
      assert.ok(Number.isInteger(b.volume) && b.volume >= 0);
      if (isHk && period === '1m') assert.ok(b.time < '12:00' || b.time >= '13:00');
    });
    const html = window.FolioViews.renderKlineSvg(eq, period, true, 0);
    assert.equal((html.match(/class="k-bar"/g) || []).length, counts[i]);
    assert.ok(html.includes(session.label) && html.includes(intraday.date) && html.includes('Time: 09:30'));
    assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  }
  assert.equal(window.FolioViews.chartBars(eq, '1d'), eq.daily);
}
const hkView = tab => window.FolioViews.render('/workspace', {...state, activeSymbol: hk.symbol, workspaceTab: tab}, market);
assert.equal(hk.daily.at(-1).time, asOf.slice(0, 10));
assert.equal(window.FolioViews.quotePrice(window.FolioViews.watchQuote(market, hk.symbol)), 'HK$372.80');
assert.match(hkView('chart'), /2026-11-18/);
assert.match(hkView('financials'), /2073\.36/);
assert.match(hkView('news'), /腾讯公布 2026 年第三季度业绩/);
assert.match(window.FolioViews.render('/today', state, market), /HK\$372\.80/);
assert.equal(market.equities[hk.symbol], undefined);
for (const [sym, record] of Object.entries(issuers)) {
  const metrics = window.FolioViews.renderComparisonFundamentals([sym]);
  assert.doesNotMatch(metrics, /NaN|undefined|Infinity/);
  for (const field of ['marketCap', 'pe', 'ps']) {
    const obs = record.valuation[field];
    assert.ok(obs.date <= asOf.slice(0, 10) && obs.value > 0);
    assert.ok(metrics.includes(obs.date));
  }
  assert.ok(record.financials.grossProfit > 0 && record.financials.grossProfit <= record.financials.revenue);
  assert.ok(Date.parse(record.annualReturn.publishedAt) <= Date.parse(asOf));
  assert.ok(metrics.includes(record.annualReturn.yearEnd));
}
const cmp = window.FolioViews.render('/compare', state, market);
assert.match(cmp, /27\.04×/);
assert.match(cmp, /2026-09-16/);
assert.match(window.FolioViews.render('/discover', {...state, discoverTaskId: 'pe-under-5y'}, market), /尚未执行/);
for (const page of ['index.html', 'mobile.html']) {
  assert.match(read(page), /issuer-snapshot\.js[\s\S]+intraday-snapshot\.js[\s\S]+views\.js/);
  assert.match(read(page), /href="issuer\.css"/);
}
assert.equal(Object.keys(window.FOLIO_MARKET_SNAPSHOT.equities).length, 8);
assert.equal(window.FOLIO_COPILOT_SCENARIOS.length, 7);
assert.ok(window.FOLIO_COPILOT_SCENARIOS.some((s) => s.id === 'research-followup'));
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
