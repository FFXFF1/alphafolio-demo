import yahooChart from './yahoo-chart.mjs';

const pages = new Map([
  ['/', '/index.html'],
  ['/mobile', '/mobile.html'],
  ['/about', '/about.html'],
]);

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/yahoo/chart') return yahooChart.fetch(request);

    if (url.pathname === '/mobile/' || url.pathname === '/about/') {
      url.pathname = url.pathname.slice(0, -1);
      return Response.redirect(url, 307);
    }

    const html = pages.get(url.pathname);
    if (!html) return env.ASSETS.fetch(request);
    url.pathname = html;
    return env.ASSETS.fetch(new Request(url, request));
  },
};
