const chartOrigin = 'https://query1.finance.yahoo.com/v8/finance/chart/';
const chartUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const ranges = new Set(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max']);
const intervals = new Set(['1m', '2m', '5m', '15m', '30m', '60m', '90m', '1h', '1d', '5d', '1wk', '1mo', '3mo']);

function reply(status, payload, cacheControl = 'no-store') {
  return Response.json(payload, {
    status,
    headers: { 'Cache-Control': cacheControl, 'X-Content-Type-Options': 'nosniff' },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/yahoo/chart') return reply(404, { ok: false, error: 'Not found' });
    if (request.method !== 'GET') return reply(405, { ok: false, error: 'Method not allowed' });

    const ticker = url.searchParams.get('ticker') ?? 'NVDA';
    const range = url.searchParams.get('range') ?? '3mo';
    const interval = url.searchParams.get('interval') ?? '1d';
    if (!/^\^?[A-Z0-9][A-Z0-9.=-]{0,15}$/i.test(ticker)) {
      return reply(400, { ok: false, error: 'Invalid ticker' });
    }
    if (!ranges.has(range)) return reply(400, { ok: false, error: 'Invalid range' });
    if (!intervals.has(interval)) return reply(400, { ok: false, error: 'Invalid interval' });

    const upstream = new URL(encodeURIComponent(ticker.toUpperCase()), chartOrigin);
    upstream.search = new URLSearchParams({ range, interval });
    try {
      const result = await fetch(upstream, {
        headers: { Accept: 'application/json', 'User-Agent': chartUserAgent },
        redirect: 'manual',
        signal: AbortSignal.timeout(8_000),
      });
      if (!result.ok) {
        console.warn('Yahoo chart returned an HTTP error', result.status);
        return reply(502, { ok: false, error: 'Yahoo Finance unavailable', upstreamStatus: result.status });
      }
      const data = await result.json();
      if (!Array.isArray(data?.chart?.result) || !data.chart.result.length) {
        return reply(502, { ok: false, error: 'Yahoo Finance chart unavailable' });
      }
      return reply(200, { ok: true, data }, 'public, max-age=60');
    } catch (error) {
      console.warn('Yahoo chart request could not be completed', error.name);
      return reply(502, { ok: false, error: 'Yahoo Finance unavailable' });
    }
  },
};
