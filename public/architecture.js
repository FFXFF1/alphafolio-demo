'use strict';

(() => {
  const seenKey = 'alphafolio_architecture_seen_v1';
  const modules = {
    research: { title: '深度研究编排', meta: 'Planner · Checkpoint', detail: '支持手动策略与自然语言意图映射，由 Planner 冻结取证计划，检查点保存计划、已完成的结果与仍在执行的调用。中断后复用已落盘的结果，从尚未完成的步骤恢复。' },
    workbench: { title: '研究工作区', meta: '行情 · 组合 · 报告', detail: '当前工作区的页面、标的、持仓与研报指针（activeReportId）进入本轮提问上下文。Copilot 可按需读取研报与证据链开展追问，并沉淀用于后续投资逻辑复盘。' },
    electron: { title: 'Electron 进程隔离', meta: 'IPC · CredentialStore', detail: '渲染进程从预加载层调用白名单 IPC。凭证由主进程管理，在系统支持时通过 safeStorage 加密。' },
    run: { title: 'Session / Run 执行控制', meta: 'RunManager', detail: 'Session 保存多轮对话，Run 记录一次执行。开始前预占执行权，终态落库并将会话恢复至 idle 后再释放。' },
    pi: { title: '会话切换与扩展恢复', meta: 'PiRuntimeAdapter', detail: '一个 Pi 子进程通过 JSONL 进行通信，各会话使用独立文件。可选扩展故障时，适配器可以用核心扩展重试。' },
    skills: { title: '投研策略渐进加载', meta: 'SkillHub V2', detail: '运行时先提供技能索引，再按需读取策略资料。能力注册表给出依赖状态，供工作台判断技能是否就绪。' },
    privacy: { title: '持仓输出脱敏', meta: 'wrapToolsWithPrivacy', detail: '在 minimal 或 standard 隐私级别，工具在返回结果前裁剪明细并保留摘要。原有取消信号继续传给工具。' },
    capabilities: { title: '只读能力契约', meta: 'Capability Registry', detail: '行情、组合与研究能力共用一套标识和契约。工具注册、界面可用性和技能依赖由同一份能力信息驱动。' },
    router: { title: '主备路由', meta: 'ProviderRouter', detail: '按能力和配置选择提供方。备用结果保留实际来源与新鲜度，数据缺口随结果返回。收到取消信号时退出路由。' },
    trace: { title: '执行证据', meta: 'projectTrace', detail: '把运行和工具事件投影成只读时间线，保留实际状态与来源，供界面和评测读取。' },
    rules: { title: '确定性断言', meta: 'Deterministic Evaluators', detail: '规则读取工具记录，核对参数、数据来源、新鲜度和失败恢复情况，给出可以复查的评价结果。' },
    judge: { title: '语义评测', meta: 'LLM Judge', detail: '配置评测模型后，Judge 按用例检查研究回答。评测模型自身异常时记录 judge_error，保留原始运行记录。' },
    eval: { title: '回归门禁与反馈飞轮', meta: 'Eval · PR Smoke', detail: '聚合用例结果并与基线比较，用 CI 回归门禁检查改动后的研究质量；观点事后校准识别出的失误样本可离线导出为候选回归用例，形成可审计的受控进化闭环。' },
  };
  const responsibilities = {
    workbench: '从行情、持仓与报告发起研究', research: '冻结取证计划，保存步骤结果', electron: '白名单 IPC 与本机凭据存储',
    run: 'Session 保存对话，Run 记录单次执行', pi: '按会话切换 JSONL，隔离上下文', skills: '先读技能索引，再载入策略资料',
    privacy: '按隐私级别裁剪持仓明细', capabilities: '统一工具输入、可用性与依赖', router: '按能力切换数据源，标记时效',
    trace: '只读事件投影', rules: '来源、时效与恢复', judge: '可选 · 异常单独记录', eval: '用例结果与基线对照',
  };
  const guarantees = {
    run: '预占单活跃锁，终态落库后释放', pi: '可选扩展故障时，用核心扩展重试', skills: '检查技能依赖与可读路径',
    privacy: '取消信号透传至底层工具', router: '将实际来源写入结果',
  };
  const bands = [
    { title: '桌面研究工作区', technical: 'Desktop shell', tone: 'slate', nodes: ['workbench', 'research', 'electron'], bridge: '当前标的与持仓上下文经 IPC 进入内核' },
    { title: 'Agent 运行内核', technical: 'Execution kernel', tone: 'main', nodes: ['run', 'pi', 'skills'], links: ['调度', '加载'], bridge: '代码级隐私边界 · 持仓明细在工具层脱敏' },
    { title: '隐私与数据路由', technical: 'Privacy &amp; providers', tone: 'indigo', nodes: ['privacy', 'capabilities', 'router'], links: [null, '选源'], bridge: '运行事件与数据来源进入 Trace' },
    { title: '证据追踪与回归', technical: 'Trace &amp; evaluation', tone: 'trace', nodes: ['trace', 'rules', 'judge', 'eval'], links: ['', '', ''] },
  ];
  const states = {
    ready: { title: '工作区就绪', meta: 'idle · 收集标的与任务', detail: '从工作区提交研究请求，携带当前标的和所选会话的上下文。', tone: 'slate' },
    reserve: { title: '预占执行权', meta: '单活跃 Run · 切换会话', detail: 'RunManager 在启动前预占执行权，Pi 切换到该会话对应的 JSONL 文件。', tone: 'main' },
    running: { title: '执行研究工具', meta: 'running · 按能力取数', detail: 'Pi 发起工具调用，路由器选择数据源，组合工具按隐私级别处理返回结果。', tone: 'main' },
    completed: { title: '完整交付', status: 'completed', meta: '保存报告与引用', detail: '本轮所需证据已齐备。保存研究报告、引用与实际取数来源，供后续复盘。', tone: 'trace' },
    extension: { title: '核心扩展重试', meta: '可选扩展异常', detail: '移除出错的可选扩展，使用核心扩展重新尝试，再回到运行路径。', tone: 'recovery' },
    fallback: { title: '备源取数', meta: '主源失败或超时', detail: '在当前能力的候选链查询备源，保留实际来源。可交付部分转入报告，无法完成的任务进入失败终态。', tone: 'recovery' },
    failed: { title: '执行失败', status: 'failed', meta: '保留错误与工具记录', detail: '运行时故障和不可恢复的任务会落库为 failed。后续可查看错误与已产生的事件。', tone: 'stop' },
    partial: { title: '部分交付', status: 'partial', meta: '保留证据，列出缺失字段', detail: '已有证据可以支持部分结论。报告保留成功步骤的来源，逐项标注缺失数据。深度研究恢复验收中，已取回的新闻就这样进入了最终报告。', tone: 'recovery' },
    cancelled: { title: '已取消', status: 'cancelled', meta: '中断调用，释放执行权', detail: '用户停止或预算触发取消时，当前调用接收取消信号，主备路由一并停止。保存已有文本与停止原因后释放执行权。', tone: 'stop' },
    trace: { title: '归档与追踪', meta: 'Trace 投影 · 评测输入', detail: '将报告、缺口、失败或取消事件按运行归档，形成供界面和评测读取的时间线。', tone: 'trace' },
  };
  const edges = [
    { from: ['ready', 'right'], to: ['reserve', 'left'], tone: 'main', label: '提交', modes: ['main', 'recovery', 'stop'] },
    { from: ['reserve', 'right'], to: ['running', 'left'], tone: 'main', label: '调度', modes: ['main', 'recovery', 'stop'] },
    { from: ['running', 'right'], to: ['completed', 'left'], tone: 'trace', label: '齐备', modes: ['main'] },
    { from: ['reserve', 'bottom'], to: ['extension', 'top'], tone: 'recovery', label: '扩展异常', modes: ['recovery'] },
    { from: ['extension', 'top', 0.81], to: ['running', 'bottom', 0.22], bend: 'row', tone: 'recovery', modes: ['recovery'] },
    { from: ['running', 'bottom', 0.65], to: ['fallback', 'top', 0.65], tone: 'recovery', label: '主源失败', labelSide: 'left', modes: ['recovery'] },
    { from: ['fallback', 'top', 0.87], to: ['completed', 'bottom', 0.18], bend: 'row', tone: 'recovery', modes: ['recovery'] },
    { from: ['fallback', 'right'], to: ['failed', 'left'], tone: 'recovery', modes: ['recovery'] },
    { from: ['fallback', 'bottom'], to: ['partial', 'top'], tone: 'recovery', label: '仍缺字段', modes: ['recovery'] },
    { from: ['partial', 'right'], to: ['trace', 'left'], tone: 'trace', modes: ['recovery'] },
    { from: ['running', 'left', 0.76], to: ['cancelled', 'right'], bend: 'column', tone: 'stop', modes: ['stop'] },
    { from: ['completed', 'right'], to: ['trace', 'right'], bend: 'outer', tone: 'trace', modes: ['main', 'recovery'] },
    { from: ['failed', 'bottom'], to: ['trace', 'top'], tone: 'stop', label: '保留错误', modes: ['recovery'] },
    { from: ['cancelled', 'bottom'], to: ['trace', 'bottom'], bend: 'bottom', tone: 'stop', modes: ['stop'] },
  ];
  const filters = [
    { id: 'all', label: '全部路径', selection: 'running' },
    { id: 'main', label: '正常执行', selection: 'running' },
    { id: 'recovery', label: '降级与缺口', selection: 'partial' },
    { id: 'stop', label: '取消任务', selection: 'cancelled' },
  ];
  const highlights = [
    { target: 'privacy', tone: 'main', icon: 'shield', title: '持仓明细在工具层裁剪', need: '分析组合集中度时，模型只需要相关的敞口摘要。', solution: '工具按隐私级别裁剪账户字段，再向模型返回结果。', check: '在隐私模式下核对工具返回的持仓字段。' },
    { target: 'router', tone: 'indigo', icon: 'gitCompare', title: '切换备源后仍能追溯', need: '主源超时时，引用容易沿用原来的来源名称。', solution: '路由器把实际提供方、取数时间和新鲜度随结果传给报告。', check: '核对备源结果的提供方与时间戳。' },
    { target: 'run', tone: 'recovery', icon: 'clock', title: '每次执行都有明确终态', need: '用户停止任务后，会话可能仍显示执行中。', solution: 'Run 保存终态和停止原因，再释放执行权。', check: '取消后核对运行记录和会话的 idle 状态。' },
    { target: 'trace', tone: 'trace', icon: 'scales', title: '执行记录与评测结果分开保存', need: '评测模型报错时，仍要能还原原始研究过程。', solution: '先投影工具事件，再运行断言和可选的语义评测。', check: 'Judge 异常标为 judge_error，原始 Trace 仍可查。' },
  ];
  const tabs = [
    ['overview', '架构全景'],
    ['runtime', '核心状态机'],
    ['highlights', '核心架构亮点'],
  ];

  function node(id, entry, tone, isState = false, linkLabel) {
    const area = isState ? ' style="grid-area:' + id + '"' : '';
    const guard = !isState && guarantees[id];
    return '<div class="arch-cell" data-arch-cell="' + id + '" data-tone="' + tone + '"' + area + '>' +
      '<button type="button" class="arch-node" data-arch-node="' + id + '" aria-pressed="false">' +
      (isState ? '' : '<small>' + entry.meta + '</small>') +
      (entry.status ? '<code class="arch-state-status">' + entry.status + '</code>' : '') +
      '<strong>' + entry.title + '</strong><span>' + (isState ? entry.meta : responsibilities[id]) + '</span>' +
      (guard ? '<em>' + guard + '</em>' : '') + '</button>' +
      '<p class="arch-inline">' + entry.detail + '</p>' +
      (linkLabel == null ? '' : '<i class="arch-wire" aria-hidden="true"><b>' + linkLabel + '</b></i>') + '</div>';
  }

  function inspector() {
    return '<aside class="arch-inspector" aria-live="polite">' +
      '<div class="arch-inspector-title"><h3></h3><span></span></div><p></p></aside>';
  }

  function overview() {
    return '<div class="arch-map" role="group" aria-label="AlphaFolio 架构图">' +
      bands.map(({ title, technical, tone, nodes, links, bridge }, level) => (
        '<div class="arch-band" data-tone="' + tone + '"><h3><span class="arch-level">0' + (level + 1) + '</span>' +
        title + ' <small lang="en">' + technical + '</small></h3><div class="arch-row">' +
        nodes.map((id, i) => node(id, modules[id], tone, false, links?.[i])).join('') +
        '</div></div>' +
        (bridge ? '<div class="arch-bridge" data-from="' + tone + '"><i aria-hidden="true"></i><span>' + bridge + '</span><i aria-hidden="true"></i></div>' : '')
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
      '</div></div><div class="arch-state-board"><div class="arch-state-graph" aria-label="研究任务状态转换图" data-mode="all">' +
      '<svg class="arch-edges" aria-hidden="true" focusable="false"><defs>' + markers + '</defs>' + lines + '</svg>' +
      '<div class="arch-state-grid">' + Object.entries(states).map(([id, entry]) => {
        const rowLabel = {
          ready: '<p class="arch-phone-label" data-group="common">研究主链</p>',
          extension: '<p class="arch-phone-label" data-group="branches">故障处理</p>',
          cancelled: '<p class="arch-phone-label" data-group="stop">中断处理</p>',
          trace: '<p class="arch-phone-label" data-group="report">终态落库</p>',
        }[id] || '';
        return rowLabel + node(id, entry, entry.tone, true);
      }).join('') + '</div></div><div class="arch-legend" aria-label="状态图例"><span data-tone="main">执行</span><span data-tone="recovery">降级与缺口</span><span data-tone="stop">失败或取消</span><span data-tone="trace">交付与归档</span></div></div>' + inspector();
  }

  function highlightCards() {
    return '<div class="arch-proof" data-tone="main"><div class="arch-proof-copy"><span>NVDA · Checkpoint 恢复验收</span><h3>中断后，从报告综合步骤继续</h3>' +
      '<p>重启后复用已保存的新闻，报告标注缺失字段。</p><a href="about.html#recovery-case">查看恢复案例 <span aria-hidden="true">↗</span></a></div>' +
      '<dl class="arch-proof-counts"><div><dt>新闻取回</dt><dd>1<small>次</small></dd></div><div><dt>综合尝试</dt><dd>2<small>次</small></dd></div><div><dt>报告落盘</dt><dd>1<small>份</small></dd></div></dl></div>' +
      '<div class="arch-highlights">' + highlights.map(({ target, tone, icon, title, need, solution, check }) => (
      '<section class="arch-highlight-card" data-tone="' + tone + '"><div class="arch-card-top"><i aria-hidden="true">' + window.FolioViews.icon(icon, 17) + '</i><code>' + modules[target].meta + '</code></div><h3>' + title + '</h3>' +
      '<dl><div><dt>难点</dt><dd>' + need + '</dd></div><div><dt>实现</dt><dd>' + solution + '</dd></div></dl>' +
      '<div class="arch-check"><strong>核验点</strong><p>' + check + '</p></div>' +
      '<button type="button" class="arch-module-link" data-arch-jump="' + target + '" aria-label="在全景图定位' + modules[target].title + '">在全景图定位<span aria-hidden="true">→</span></button></section>'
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
      } else if (bend === 'bottom') {
        route = 'V' + (bounds.height - 8) + ' H' + x2 + ' V' + y2;
      } else if (bend === 'column' || bend === 'outer') {
        const middle = bend === 'outer' ? bounds.width - 6 : x1 - 8;
        route = 'H' + middle + ' V' + y2 + ' H' + x2;
      }
      path.setAttribute('d', 'M' + x1 + ' ' + y1 + ' ' + route);
      const label = transition.querySelector('text');
      if (label) {
        const horizontal = from[1] === 'right' && to[1] === 'left';
        const left = labelSide === 'left';
        label.setAttribute('text-anchor', horizontal ? 'middle' : (left ? 'end' : 'start'));
        label.setAttribute('x', horizontal ? (x1 + x2) / 2 : x1 + (left ? -7 : 7));
        label.setAttribute('y', (y1 + y2) / 2 + (horizontal ? -6 : 3));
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
      const fullPageLink = host.closest('dialog')?.querySelector('.arch-dialog-footer a');
      if (fullPageLink) fullPageLink.hash = index === 0 ? 'architecture' : 'architecture-' + tabs[index][0];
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
      detail.querySelector('.arch-inspector-title span').textContent = entry.status || entry.meta;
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
    select(overviewPanel, 'run', modules);
    filter('all');
    if (host.hasAttribute('data-architecture-page')) {
      function followAnchor() {
        const match = tabs.findIndex(([id]) => location.hash === '#architecture-' + id);
        if (match >= 0) {
          activate(match);
          host.closest('section').scrollIntoView();
        }
      }
      followAnchor();
      window.addEventListener('hashchange', followAnchor);
    }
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
    '<div><h2 id="arch-dialog-title" tabindex="-1" autofocus>AlphaFolio 架构导览</h2><p>一次研究任务如何取数、恢复并生成带证据的报告</p></div>',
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
