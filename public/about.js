'use strict';

(() => {
  let theme;
  try {
    theme = JSON.parse(localStorage.getItem('alphafolio_demo_state_v1'))?.theme;
  } catch {}
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    document.documentElement.dataset.theme = ['light', 'dark'].includes(theme) ? theme : (systemTheme.matches ? 'dark' : 'light');
  }
  applyTheme();
  systemTheme.addEventListener('change', applyTheme);
  const narrow = window.matchMedia('(max-width: 700px)');
  const caseLinks = document.querySelectorAll('.workflow a[href^="index.html"]');
  function linkWorkspaces() {
    for (const link of caseLinks) link.href = (narrow.matches ? 'mobile.html' : 'index.html') + link.hash;
  }
  linkWorkspaces();
  narrow.addEventListener('change', linkWorkspaces);
  const views = window.FolioViews;
  for (const el of document.querySelectorAll('[data-icon]')) {
    el.innerHTML = views.icon(el.dataset.icon, 19);
  }

  const buttons = document.querySelectorAll('.tickers button');
  const chart = document.querySelector('#market-chart');
  function showSymbol(symbol) {
    const equity = { symbol };
    const bars = views.chartBars(equity, '15m');
    if (!bars.length) return;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.symbol === symbol));
    }
    const close = bars[bars.length - 1].close.toFixed(2);
    const ticker = symbol.split('.')[0];
    document.querySelector('#market-price').textContent = '$' + close;
    document.querySelector('#market-caption').textContent = ticker + ' · 15 分钟线 · 收盘（美元）';
    chart.innerHTML = views.renderKlineSvg(equity, '15m', false, null);
    const svg = chart.querySelector('svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', ticker + ' ' + window.FOLIO_INTRADAY.date + ' 的分时走势，收盘 ' + close + ' 美元');
  }
  for (const button of buttons) button.addEventListener('click', () => showSymbol(button.dataset.symbol));
  showSymbol('NVDA.US');
})();
