'use strict';

(() => {
  const seenKey = 'alphafolio_architecture_seen_v1';
  const modules = {
    workbench: { title: '研究工作区', meta: '行情 · 组合 · 报告', detail: '当前工作区的页面、标的和组合进入本轮提问上下文。研究报告可以沉淀证据，并用于后续投资逻辑复盘。' },
    electron: { title: 'Electron 进程隔离', meta: 'IPC · CredentialStore', detail: '渲染进程从预加载层调用白名单 IPC。凭证由主进程管理，在系统支持时通过 safeStorage 加密。' },
    run: { title: '会话与执行', meta: 'SessionManager · RunManager', detail: 'Session 保存多轮对话，Run 记录一次执行。开始前预占执行权，终态落库并将会话恢复至 idle 后再释放。' },
    pi: { title: 'Pi 运行时', meta: 'PiRuntimeAdapter · JSONL', detail: '一个 Pi 子进程通过 JSONL 进行通信，各会话使用独立文件。可选扩展故障时，适配器可以用核心扩展重试。' },
    skills: { title: '研究技能', meta: 'SkillHub', detail: '运行时先提供技能索引，再按需读取策略资料。能力注册表给出依赖状态，供工作台判断技能是否就绪。' },
    privacy: { title: '持仓输出脱敏', meta: 'wrapToolsWithPrivacy', detail: '在 minimal 或 standard 隐私级别，工具在返回结果前裁剪明细并保留摘要。原有取消信号继续传给工具。' },
    capabilities: { title: '只读能力契约', meta: 'Capability Registry', detail: '行情、组合与研究能力共用一套标识和契约。工具注册、界面可用性和技能依赖由同一份能力信息驱动。' },
    router: { title: '主备路由', meta: 'ProviderRouter', detail: '按能力和配置选择提供方。备用结果保留实际来源与新鲜度，数据缺口随结果返回。收到取消信号时退出路由。' },
    trace: { title: '执行证据', meta: 'projectTrace', detail: '把运行和工具事件投影成只读时间线，保留实际状态与来源，供界面和评测读取。' },
    eval: { title: '评测与回归', meta: 'Eval · PR Smoke', detail: '用断言检查来源、新鲜度和失败恢复，再用 Judge 检查回答。Judge 自身失败单独记录为 judge_error。' },
  };
  const bands = [
    { title: '桌面工作台', tone: 'slate', nodes: ['workbench', 'electron'], bridge: '白名单 IPC · 工作区上下文' },
    { title: 'Agent 运行内核', tone: 'main', nodes: ['run', 'pi', 'skills'], bridge: '只读工具调用' },
    { title: '能力与数据源', tone: 'indigo', nodes: ['privacy', 'capabilities', 'router'], bridge: '运行事件与来源记录' },
    { title: '执行证据与回归', tone: 'trace', nodes: ['trace', 'eval'] },
  ];
  const states = {
    ready: { title: '工作区就绪', meta: 'idle · 收集标的与任务', detail: '从工作区提交研究请求，携带当前标的和所选会话的上下文。', tone: 'slate' },
    reserve: { title: '预占执行权', meta: '单活跃 Run · 切换会话', detail: 'RunManager 在启动前预占执行权，Pi 切换到该会话对应的 JSONL 文件。', tone: 'main' },
    running: { title: '执行研究工具', meta: 'running · 按能力取数', detail: 'Pi 发起工具调用，路由器选择数据源，组合工具按隐私级别处理返回结果。', tone: 'main' },
    completed: { title: '已完成', meta: 'completed · 报告与证据', detail: '保存回答和引用证据。少量能力失败时，仍可交付部分研究结果，并标记缺少的字段。', tone: 'trace' },
    extension: { title: '核心扩展重试', meta: '可选扩展异常', detail: '移除出错的可选扩展，使用核心扩展重新尝试，再回到运行路径。', tone: 'recovery' },
    fallback: { title: '备源取数', meta: '主源失败或超时', detail: '在当前能力的候选链查询备源，保留实际来源。可交付部分转入报告，无法完成的任务进入失败终态。', tone: 'recovery' },
    failed: { title: '执行失败', meta: 'failed · 保存错误', detail: '运行时故障和不可恢复的任务会落库为 failed。后续可查看错误与已产生的事件。', tone: 'stop' },
    cancelled: { title: '已取消', meta: 'cancelled · 中断调用', detail: '用户停止或预算触发取消时，信号中断当前工具与数据源。运行保存部分文本与停止原因，释放执行权。', tone: 'stop' },
    trace: { title: '归档与追踪', meta: 'Trace 投影 · 评测输入', detail: '将完成、失败和取消的运行归档，形成供界面和评测读取的事件视图。', tone: 'trace' },
  };
  const edges = [
    { from: ['ready', 'right'], to: ['reserve', 'left'], tone: 'main', modes: ['main', 'recovery', 'stop'] },
    { from: ['reserve', 'right'], to: ['running', 'left'], tone: 'main', modes: ['main', 'recovery', 'stop'] },
    { from: ['running', 'right'], to: ['completed', 'left'], tone: 'trace', modes: ['main'] },
    { from: ['reserve', 'bottom'], to: ['extension', 'top'], tone: 'recovery', label: '扩展异常', modes: ['recovery'] },
    { from: ['extension', 'top', 0.81], to: ['running', 'bottom', 0.22], bend: 'row', tone: 'recovery', modes: ['recovery'] },
    { from: ['running', 'bottom', 0.65], to: ['fallback', 'top', 0.65], tone: 'recovery', label: '主源失败', labelSide: 'left', modes: ['recovery'] },
    { from: ['fallback', 'top', 0.87], to: ['completed', 'bottom', 0.18], bend: 'row', tone: 'recovery', modes: ['recovery'] },
    { from: ['fallback', 'right'], to: ['failed', 'left'], tone: 'recovery', modes: ['recovery'] },
    { from: ['running', 'left', 0.76], to: ['cancelled', 'right'], bend: 'column', tone: 'stop', modes: ['stop'] },
    { from: ['completed', 'right'], to: ['trace', 'right'], bend: 'outer', tone: 'trace', modes: ['main', 'recovery'] },
    { from: ['failed', 'bottom'], to: ['trace', 'top'], tone: 'stop', label: '保留错误', modes: ['recovery'] },
    { from: ['cancelled', 'right', 0.76], to: ['trace', 'left', 0.76], tone: 'stop', modes: ['stop'] },
  ];
  const filters = [
    { id: 'all', label: '全部路径', selection: 'running' },
    { id: 'main', label: '主链', selection: 'running' },
    { id: 'recovery', label: '降级', selection: 'fallback' },
    { id: 'stop', label: '取消', selection: 'cancelled' },
  ];
  const highlights = [
    { target: 'privacy', tone: 'main', title: '持仓明细在工具层裁剪', need: '组合工具需要返回账户信息，后续模型只需要本轮相关的证据。', solution: '在工具结果交给模型前按隐私级别裁剪明细，把摘要和取消信号继续往下传。' },
    { target: 'router', tone: 'indigo', title: '数据来源跟着结果走', need: '只用一个提供方容易遇到缺字段、不可用或超时。', solution: '按能力切换到可用备源，将实际来源、新鲜度和缺口一起传给研究报告。' },
    { target: 'run', tone: 'recovery', title: '长任务具备明确终态', need: '扩展出错或用户停止时，界面需要知道这一轮结束在什么状态。', solution: '用单活跃 Run 管住执行，分别落库完成、失败和取消。可选扩展故障时尝试核心扩展。' },
    { target: 'trace', tone: 'trace', title: '执行事实独立于评测', need: '需要分辨研究结论有问题，还是评测模型自身的返回有问题。', solution: '先投影执行事件，再跑规则与 Judge。Judge 异常单独记录，保留可回归的执行证据。' },
  ];
  const tabs = [
    ['overview', '架构全景'],
    ['runtime', '核心状态机'],
    ['highlights', '核心架构亮点'],
  ];

  function node(id, entry, tone, isState = false) {
    const area = isState ? ' style="grid-area:' + id + '"' : '';
    return '<div class="arch-cell" data-arch-cell="' + id + '" data-tone="' + tone + '"' + area + '>' +
      '<button type="button" class="arch-node" data-arch-node="' + id + '" aria-pressed="false">' +
      '<strong>' + entry.title + '</strong><span>' + entry.meta + '</span></button>' +
      '<p class="arch-inline">' + entry.detail + '</p></div>';
  }

  function inspector() {
    return '<aside class="arch-inspector" aria-live="polite">' +
      '<div class="arch-inspector-title"><h3></h3><span></span></div><p></p></aside>';
  }

  function overview() {
    return '<div class="arch-map" aria-label="AlphaFolio 架构图">' +
      bands.map(({ title, tone, nodes, bridge }) => (
        '<div class="arch-band" data-tone="' + tone + '"><h3>' + title + '</h3><div class="arch-row">' +
        nodes.map((id) => node(id, modules[id], tone)).join('<span class="arch-link" aria-hidden="true"></span>') +
        '</div></div>' +
        (bridge ? '<div class="arch-bridge"><span>' + bridge + '</span></div>' : '')
      )).join('') + '</div>' + inspector();
  }

  function runtime() {
    const markers = ['main', 'trace', 'recovery', 'stop'].map((tone) => (
      '<marker id="alpha-arch-arrow-' + tone + '" data-tone="' + tone +
      '" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">' +
      '<path d="M0 1 L7 4 L0 7 Z"></path></marker>'
    )).join('');
    const lines = edges.map(({ tone, label }, index) => {
      const path = '<path data-arch-edge="' + index + '" marker-end="url(#alpha-arch-arrow-' + tone + ')"></path>';
      const note = label ? '<text class="arch-edge-label">' + label + '</text>' : '';
      return '<g data-arch-transition="' + index + '" data-tone="' + tone + '">' + path + note + '</g>';
    }).join('');
    return '<div class="arch-run-controls"><div class="arch-filter" role="group" aria-label="运行路径">' +
      filters.map(({ id, label }) => (
        '<button type="button" data-arch-path="' + id + '" aria-pressed="' + (id === 'all') + '">' + label + '</button>'
      )).join('') +
      '</div><div class="arch-legend" aria-label="状态图例"><span data-tone="main">执行</span><span data-tone="recovery">降级</span><span data-tone="stop">终止</span><span data-tone="trace">产出与归档</span></div></div>' +
      '<div class="arch-state-graph" aria-label="研究任务状态转换图" data-mode="all">' +
      '<svg class="arch-edges" aria-hidden="true" focusable="false"><defs>' + markers + '</defs>' + lines + '</svg>' +
      '<div class="arch-state-grid">' + Object.entries(states).map(([id, entry]) => {
        const rowLabel = {
          ready: '<p class="arch-phone-label" data-group="common">研究主链</p>',
          extension: '<p class="arch-phone-label" data-group="branches">故障处理</p>',
          cancelled: '<p class="arch-phone-label" data-group="stop">中断处理</p>',
          trace: '<p class="arch-phone-label" data-group="report">终态落库</p>',
        }[id] || '';
        return rowLabel + node(id, entry, entry.tone, true);
      }).join('') + '</div></div>' + inspector();
  }

  function highlightCards() {
    return '<div class="arch-highlights">' + highlights.map(({ target, tone, title, need, solution }) => (
      '<section class="arch-highlight-card" data-tone="' + tone + '"><h3>' + title + '</h3>' +
      '<dl><div><dt>难点</dt><dd>' + need + '</dd></div><div><dt>实现</dt><dd>' + solution + '</dd></div></dl>' +
      '<button type="button" class="arch-module-link" data-arch-jump="' + target + '">查看 ' + modules[target].meta + '<span aria-hidden="true">↗</span></button></section>'
    )).join('') + '</div>';
  }

  function placeEdges(graph) {
    const svg = graph.querySelector('.arch-edges');
    const bounds = graph.getBoundingClientRect();
    if (!bounds.height || getComputedStyle(svg).display === 'none') return;
    const boxes = new Map([...graph.querySelectorAll('.arch-state-grid .arch-node')]
      .map((el) => [el.dataset.archNode, el.getBoundingClientRect()]));
    svg.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
    function port([id, side, fraction = 0.5], end = false) {
      const box = boxes.get(id);
      const gap = end ? 3 : 2;
      const x = box.left - bounds.left;
      const y = box.top - bounds.top;
      if (side === 'left') return [x - gap, y + box.height * fraction];
      if (side === 'right') return [x + box.width + gap, y + box.height * fraction];
      if (side === 'top') return [x + box.width * fraction, y - gap];
      return [x + box.width * fraction, y + box.height + gap];
    }
    edges.forEach(({ from, to, bend, labelSide }, index) => {
      const [x1, y1] = port(from);
      const [x2, y2] = port(to, true);
      const transition = svg.querySelector('[data-arch-transition="' + index + '"]');
      const path = transition.querySelector('path');
      let route = 'L' + x2 + ' ' + y2;
      if (bend === 'row') {
        const middle = (y1 + y2) / 2;
        route = 'V' + middle + ' H' + x2 + ' V' + y2;
      } else if (bend === 'column' || bend === 'outer') {
        const middle = bend === 'outer' ? bounds.width - 6 : x1 - 8;
        route = 'H' + middle + ' V' + y2 + ' H' + x2;
      }
      path.setAttribute('d', 'M' + x1 + ' ' + y1 + ' ' + route);
      const label = transition.querySelector('text');
      if (label) {
        const left = labelSide === 'left';
        label.setAttribute('text-anchor', left ? 'end' : 'start');
        label.setAttribute('x', x1 + (left ? -7 : 7));
        label.setAttribute('y', (y1 + y2) / 2 + 3);
      }
    });
  }

  function renderGuide(host) {
    const pages = [overview(), runtime(), highlightCards()];
    host.innerHTML = '<div class="arch-toolbar"><div class="arch-tabs" role="tablist" aria-label="架构内容">' +
      tabs.map(([id, label], i) => (
        '<button type="button" id="arch-tab-' + id + '" role="tab" aria-controls="arch-panel-' + id +
        '" aria-selected="' + (i === 0) + '" tabindex="' + (i === 0 ? 0 : -1) + '">' + label + '</button>'
      )).join('') + '</div><span class="arch-guide-hint">点击图中节点查看说明</span></div>' +
      tabs.map(([id], i) => (
        '<div class="arch-panel" id="arch-panel-' + id + '" role="tabpanel" aria-labelledby="arch-tab-' + id +
        '"' + (i ? ' hidden' : '') + '>' + pages[i] + '</div>'
      )).join('');

    const tablist = host.querySelector('[role="tablist"]');
    const tabButtons = [...tablist.querySelectorAll('[role="tab"]')];
    const overviewPanel = host.querySelector('#arch-panel-overview');
    const runtimePanel = host.querySelector('#arch-panel-runtime');
    const graph = runtimePanel.querySelector('.arch-state-graph');
    const hint = host.querySelector('.arch-guide-hint');
    new ResizeObserver(() => placeEdges(graph)).observe(graph);

    function activate(index, focus = false) {
      tabButtons.forEach((button, i) => {
        const selected = i === index;
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
        host.querySelector('#' + button.getAttribute('aria-controls')).hidden = !selected;
      });
      hint.hidden = index === 2;
      host.scrollTop = 0;
      if (focus) tabButtons[index].focus();
    }

    function select(panel, id, data) {
      const entry = data[id];
      const buttons = panel.querySelectorAll('[data-arch-node]');
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.archNode === id));
      const detail = panel.querySelector('.arch-inspector');
      detail.dataset.tone = panel.querySelector('[data-arch-cell="' + id + '"]').dataset.tone;
      detail.querySelector('h3').textContent = entry.title;
      detail.querySelector('.arch-inspector-title span').textContent = entry.meta;
      detail.querySelector('p').textContent = entry.detail;
    }

    function filter(id) {
      const selected = filters.find((mode) => mode.id === id);
      graph.dataset.mode = id;
      for (const button of runtimePanel.querySelectorAll('[data-arch-path]')) {
        button.setAttribute('aria-pressed', String(button.dataset.archPath === id));
      }
      const related = new Set();
      edges.forEach(({ from, to, modes }, index) => {
        const visible = id === 'all' || modes.includes(id);
        if (visible) {
          related.add(from[0]);
          related.add(to[0]);
        }
        const transition = graph.querySelector('[data-arch-transition="' + index + '"]');
        transition.dataset.muted = String(!visible);
      });
      for (const cell of graph.querySelectorAll('[data-arch-cell]')) {
        cell.dataset.muted = String(!related.has(cell.dataset.archCell));
      }
      select(runtimePanel, selected.selection, states);
    }

    tablist.addEventListener('keydown', (event) => {
      const index = tabButtons.indexOf(event.target);
      if (index < 0) return;
      const length = tabButtons.length;
      const next = { ArrowLeft: (index + length - 1) % length, ArrowRight: (index + 1) % length, Home: 0, End: length - 1 };
      if (!Object.hasOwn(next, event.key)) return;
      event.preventDefault();
      activate(next[event.key], true);
    });
    host.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const tab = tabButtons.indexOf(button);
      if (tab >= 0) {
        activate(tab);
      } else if (button.dataset.archPath) {
        filter(button.dataset.archPath);
      } else if (button.dataset.archNode) {
        const panel = button.closest('[role="tabpanel"]');
        select(panel, button.dataset.archNode, panel === overviewPanel ? modules : states);
      } else if (button.dataset.archJump) {
        const id = button.dataset.archJump;
        activate(0);
        select(overviewPanel, id, modules);
        overviewPanel.querySelector('[data-arch-node="' + id + '"]').focus();
      }
    });
    select(overviewPanel, 'privacy', modules);
    filter('all');
  }

  const detailPage = document.querySelector('[data-architecture-page]');
  if (detailPage) renderGuide(detailPage);
  if (!document.body.hasAttribute('data-architecture-welcome')) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'arch-dialog';
  dialog.setAttribute('aria-labelledby', 'arch-dialog-title');
  dialog.innerHTML = [
    '<div class="arch-dialog-shell">',
    '<header class="arch-dialog-header">',
    '<img src="brand.svg" width="38" height="38" alt="" />',
    '<div><h2 id="arch-dialog-title" tabindex="-1" autofocus>AlphaFolio 架构导览</h2><p>美股投研工作台的桌面系统设计</p></div>',
    '<button class="arch-close" type="button" data-architecture-close aria-label="关闭架构导览">×</button>',
    '</header><div class="arch-guide"></div>',
    '<footer class="arch-dialog-footer">',
    '<a href="about.html#architecture">查看完整架构页 <span aria-hidden="true">↗</span></a>',
    '<button class="arch-enter" type="button" data-architecture-close>进入投研演示 <span aria-hidden="true">→</span></button>',
    '</footer></div>',
  ].join('');
  renderGuide(dialog.querySelector('.arch-guide'));
  document.body.append(dialog);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('[data-architecture-close]')) dialog.close();
  });
  function openGuide() {
    if (dialog.open) return;
    dialog.showModal();
    try { localStorage.setItem(seenKey, '1'); } catch {}
  }
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-architecture-open]')) openGuide();
  });
  let seen = false;
  try { seen = localStorage.getItem(seenKey) === '1'; } catch {}
  if (!seen) openGuide();
})();
