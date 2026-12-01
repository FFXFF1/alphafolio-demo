# AlphaFolio

AlphaFolio 是面向美股科技股的静态投研演示，支持历史 K 线、组合敞口分析、研究报告和 Agent 样例回放。由 fyx 完成演示站的品牌、样例和部署定制。演示素材来自 Helson 提供的授权静态示例，保留了市场数据快照、研究报告和评测回放样例。 [原项目演示](https://folio.helson.top/)

组合与研究事件使用示例数据。Cloudflare Worker 的 Yahoo Finance 代理可以刷新延迟报价，K 线仍来自随站发布的历史快照。

桌面及手机工作台的财务报表和新闻收录 8 只美股在内置行情截止时间（2026-11-18 21:00 UTC）前已公开的公司披露。每条记录附 SEC 原文。刷新 Yahoo 报价不会刷新这份披露快照。季度损益、期末资产与现金流分别标注期间，金额原始单位为百万美元，页面以亿美元展示。

美股对比页和财报页按字段显示 Yahoo 历史估值的观察日期。季度毛利率来自当季财报，财年 ROE 使用最近已披露年报的净利润与期初、期末平均股东权益计算。腾讯控股（0700.HK）单独展示港元历史日线与人民币季报，不纳入美元模拟组合的估值。

桌面与手机 K 线收录 2026-11-18 的 Yahoo Finance 历史分时数据，覆盖 8 只美股和腾讯控股。1 分钟、5 分钟、15 分钟和 1 小时各用该周期的原始行情，时间按交易所当地时区显示。刷新报价不会更新分时回放。

[在线演示](https://alphafolio.myfyx.top/) · [手机端](https://alphafolio.myfyx.top/mobile) · [设计架构](https://alphafolio.myfyx.top/about#architecture)

## 本地预览

从仓库根目录运行。

```sh
node scripts/verify.mjs
python -m http.server 8788 --bind 127.0.0.1 --directory public
```

- [桌面](http://127.0.0.1:8788/#/today)
- [手机](http://127.0.0.1:8788/mobile.html#/today)
- [项目介绍](http://127.0.0.1:8788/about.html)

工作台初次打开时会显示架构导览。桌面和手机顶部均可重新打开，项目介绍页也提供架构全景、运行路径和设计细节。

## 部署

- **Cloudflare Pages**。将本目录推送至自己的 GitHub 仓库。在 Pages 导入仓库，框架预设选 `None`，构建命令留空，输出目录设为 `public`。部署后验证 `/`、`/mobile`、`/about`。 [Pages 的 Git 集成](https://developers.cloudflare.com/pages/configuration/git-integration/)
- **Vercel**。导入仓库，使用根目录的 `vercel.json` 发布 `public`。`cleanUrls` 提供 `/mobile` 和 `/about`。 [Vercel 配置](https://vercel.com/docs/project-configuration)
- **Cloudflare Workers**。在已登录 Wrangler 的环境下运行 `npx wrangler deploy --dry-run` 检查，再运行 `npx wrangler deploy`。Worker 同时提供静态资源和 `/api/yahoo/chart`。 [Workers 静态资源](https://developers.cloudflare.com/workers/static-assets/)

GitHub Pages、Cloudflare Pages、Vercel 和本地纯静态预览使用内置行情快照。
