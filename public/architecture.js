'use strict';

(() => {
  const seenKey = 'alphafolio_architecture_seen_v1';

  const layers = [
    ['桌面工作台', [
      ['行情、报告与投资逻辑', '标的上下文', '工作区把行情、组合和研究放在一起。当前页面和标的作为提问上下文传给 Agent，报告与投资逻辑可继续引用研究证据。'],
      ['Electron 进程隔离', 'IPC · CredentialStore', '预加载层只暴露白名单接口，凭证由主进程管理，在系统支持时通过 safeStorage 加密。'],
    ]],
    ['Agent 运行内核', [
      ['会话与执行', 'SessionManager · RunManager', '会话保存多轮上下文，Run 表示一次执行。RunManager 在开始前预占执行权，同一时刻只带一条活动运行。'],
      ['Pi 运行时适配', 'PiRuntimeAdapter', '共用一个 Pi 子进程，每个会话有独立 JSONL 文件。可选扩展出错时可用核心扩展重试。'],
      ['研究技能', 'SkillHub', '提示词加载技能索引，运行时按需读取参考资料。界面用技能声明的依赖能力判断就绪程度。'],
    ]],
    ['能力与数据源', [
      ['只读能力契约', 'Capability Registry', '行情、组合与研究能力共用注册表，供工具、界面和技能检查能力是否可用。'],
      ['持仓输出脱敏', 'wrapToolsWithPrivacy', '在 minimal 或 standard 隐私级别，工具包装层把组合输出裁成摘要，取消信号照常传递。'],
      ['主源与备源', 'ProviderRouter', '按照各能力配置选择 Longbridge、Massive 或 Yahoo，返回实际来源与新鲜度。收到取消信号时直接退出候选链。'],
    ]],
    ['执行证据与回归', [
      ['只读追踪投影', 'projectTrace', '把运行和工具事件整理成可读时间线，保留进行中、完成或失败的实际状态。'],
      ['评测与门禁', 'Eval · PR Smoke', '用断言检查来源、新鲜度和失败恢复，用 Judge 评估回答。Judge 异常记录为独立的 judge_error。'],
    ]],
  ];

  const paths = [
    ['standard', '标准投研链路', [
      ['提交研究任务', 'RunManager 预占执行权，生成 Run 记录。'],
      ['运行中 · running', 'Pi 在当前会话里执行只读工具，报告引用成功取回的证据。'],
      ['完成 · completed', '落库回答与结束状态，会话回到 idle，释放执行权。'],
    ]],
    ['fallback', '运行时与数据源降级', [
      ['识别故障', '区分可选扩展故障和行情提供方故障。'],
      ['按环节恢复', '扩展降级时改用核心扩展重试。取数失败时按能力配置尝试备源，保留实际来源。'],
      ['交付可用结果', '研究可以带着数据缺口交付。无法完成的运行进入 failed，保留错误供追踪。'],
    ]],
    ['stop', '取消与超时收敛', [
      ['发出停止信号', '用户停止或运行预算耗尽时，请求取消当前运行。'],
      ['中断工具', '取消信号传到工具与数据源，退出当前调用链。'],
      ['取消 · cancelled', '保存已生成的部分文本和停止原因，结算后释放执行权。'],
    ]],
  ];

  const highlights = [
    ['用代码约束持仓披露', '当组合工具产生逐笔明细，隐私包装层按配置裁剪输出，再交给运行时。'],
    ['证据跟着实际来源走', '当取数改走备源，报告沿用备源的来源标记，缺失字段保留缺口。'],
    ['长任务失败时仍有终态', '会话和执行记录有独立生命周期。取消保存已有文本，运行时故障留在运行记录里。'],
    ['执行事实独立于评测', '先投影 Trace，再检查来源、遗漏和部分失败。Judge 自身出错时，评测记录可以定位到评测环节。'],
  ];

  function renderGuide(host) {
    const tabs = [
      ['overview', '架构全景'],
      ['runtime', '核心状态机'],
      ['highlights', '核心架构亮点'],
    ];
    host.innerHTML = `
      <div class="arch-tabs" role="tablist" aria-label="架构内容">
        ${tabs.map(([id, label], index) => `
          <button type="button" id="arch-tab-${id}" role="tab" aria-controls="arch-panel-${id}"
            aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join('')}
      </div>
      <div class="arch-panel" id="arch-panel-overview" role="tabpanel" aria-labelledby="arch-tab-overview">
        <p class="arch-description">展开一个模块查看它负责的工作。</p>
        <ol class="arch-layers">
          ${layers.map(([label, nodes]) => `
            <li class="arch-layer">
              <h3>${label}</h3>
              <div class="arch-nodes">
                ${nodes.map(([title, component, description]) => `
                  <details class="arch-node">
                    <summary><strong>${title}</strong><span>${component}</span></summary>
                    <p>${description}</p>
                  </details>`).join('')}
              </div>
            </li>`).join('')}
        </ol>
      </div>
      <div class="arch-panel" id="arch-panel-runtime" role="tabpanel" aria-labelledby="arch-tab-runtime" hidden>
        <label class="arch-path-filter">查看运行路径
          <select data-architecture-path>
            <option value="all">全部路径</option>
            ${paths.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}
          </select>
        </label>
        <div class="arch-run-grid">
          ${paths.map(([id, label, steps]) => `
            <section class="arch-run" data-run-path="${id}">
              <h3>${label}</h3>
              <ol>${steps.map(([title, description]) => `<li><strong>${title}</strong><p>${description}</p></li>`).join('')}</ol>
            </section>`).join('')}
        </div>
      </div>
      <div class="arch-panel" id="arch-panel-highlights" role="tabpanel" aria-labelledby="arch-tab-highlights" hidden>
        <div class="arch-highlights">
          ${highlights.map(([title, description]) => `<section><h3>${title}</h3><p>${description}</p></section>`).join('')}
        </div>
      </div>`;

    const tablist = host.querySelector('[role="tablist"]');
    const buttons = Array.from(tablist.querySelectorAll('[role="tab"]'));
    function activate(active, focus = false) {
      for (const button of buttons) {
        const selected = button === active;
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
        host.querySelector(`#${button.getAttribute('aria-controls')}`).hidden = !selected;
      }
      host.scrollTop = 0;
      if (focus) active.focus();
    }
    tablist.addEventListener('click', (event) => {
      const button = event.target.closest('[role="tab"]');
      if (button) activate(button);
    });
    tablist.addEventListener('keydown', (event) => {
      const index = buttons.indexOf(event.target);
      if (index < 0) return;
      const targets = {
        ArrowLeft: (index + buttons.length - 1) % buttons.length,
        ArrowRight: (index + 1) % buttons.length,
        Home: 0,
        End: buttons.length - 1,
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      activate(buttons[targets[event.key]], true);
    });
    host.querySelector('[data-architecture-path]').addEventListener('change', (event) => {
      for (const run of host.querySelectorAll('[data-run-path]')) {
        run.hidden = event.target.value !== 'all' && run.dataset.runPath !== event.target.value;
      }
    });
  }

  const detailPage = document.querySelector('[data-architecture-page]');
  if (detailPage) renderGuide(detailPage);
  if (!document.body.hasAttribute('data-architecture-welcome')) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'arch-dialog';
  dialog.setAttribute('aria-labelledby', 'arch-dialog-title');
  dialog.innerHTML = `
    <div class="arch-dialog-shell">
      <header class="arch-dialog-header">
        <img src="brand.svg" width="34" height="34" alt="" />
        <div><h2 id="arch-dialog-title">AlphaFolio 架构导览</h2><p>桌面工作台的组成、运行路径与设计取舍</p></div>
        <button class="arch-close" type="button" data-architecture-close aria-label="关闭架构导览">×</button>
      </header>
      <div class="arch-guide"></div>
      <footer class="arch-dialog-footer">
        <a href="about.html#architecture">查看完整架构页</a>
        <button class="arch-enter" type="button" data-architecture-close>进入投研演示</button>
      </footer>
    </div>`;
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
