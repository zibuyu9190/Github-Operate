/* GitLab 风格合并请求（MR / PR）工作台：列表页、发起页与详情页分离，用户文本只进入文本节点。 */
(function (root) {
  'use strict';
  const make = (tag, className = '', text) => {
    const item = document.createElement(tag);
    item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const button = (label, action, className = 'button quiet small') => {
    const item = make('button', className, label); item.type = 'button'; item.addEventListener('click', action); return item;
  };
  const label = (caption, input) => { const field = make('label', 'pr-field'); field.append(make('span', '', caption), input); return field; };
  const input = (tag, id, maximum) => {
    const item = make(tag); item.id = id;
    if (maximum) item.maxLength = maximum;
    return item;
  };
  const options = (select, rows, value) => {
    select.replaceChildren(...rows.map(([key, caption]) => { const item = make('option', '', caption); item.value = key; return item; }));
    select.value = rows.some(([key]) => key === value) ? value : rows[0]?.[0] || '';
  };
  const names = root.GitSimulator.ACTORS;
  const actorName = actor => names[actor]?.button || '平台';
  const avatarText = actor => ({ local: '我', remote: '协', integrator: '负' })[actor] || '平';
  const statusKind = request => request.status === 'open' && request.draft ? 'draft' : request.status;
  const stateName = request => request.status === 'merged' ? '已合并' : request.status === 'closed' ? '已关闭' : request.draft ? '草稿' : '开放';
  const checkName = value => ({ success: '通过', failure: '失败', pending: '等待结果' })[value] || '未运行';
  const lineName = (side, number) => (side === 'old' ? '旧行 ' : '新行 ') + number;
  const strategyLabel = value => ({ merge: '合并提交', squash: '压缩合并', rebase: '变基合并', external: '通过其他路径合入' })[value] || value;
  const DRAFT_PREFIX = /^\s*(?:Draft:|\[Draft\]|\(Draft\))\s*/i;
  // 连续草稿前缀（如 Draft: Draft: Order）须一次剥离，防止取消草稿后残留前缀在重绘时重新触发勾选。
  const DRAFT_PREFIXES = /^(?:\s*(?:Draft:|\[Draft\]|\(Draft\))\s*)+/i;
  const stripDraftPrefix = value => String(value || '').replace(DRAFT_PREFIXES, '').trim();
  const formatBranchTitle = branch => String(branch || '').replace(/[-_/]+/g, ' ').trim();
  const suggestTitle = (preview, source) => {
    const first = preview?.commits?.find(commit => commit?.message?.trim());
    if (first) return first.message.split(/\r?\n/)[0].trim().slice(0, 140);
    return formatBranchTitle(source).slice(0, 140);
  };

  function statNode(added, removed) {
    const group = make('span', 'pr-stats');
    group.append(make('span', 'pr-stat-add', '+' + added), make('span', 'pr-stat-del', '−' + removed));
    return group;
  }

  function actorBadge(actor) {
    const badge = make('span', 'pr-actor-chip is-' + (actor || 'platform'));
    badge.append(make('span', 'pr-avatar', avatarText(actor)), make('span', '', actorName(actor)));
    return badge;
  }

  function pipelineSummary(check) {
    if (!check) return { state: 'idle', label: '未运行', text: '当前版本尚无流水线记录' };
    if (check.structure === 'failure') return { state: 'failure', label: '失败', text: '预合并与冲突检查失败 · 模拟业务测试：' + checkName(check.business) };
    if (check.business === 'failure') return { state: 'failure', label: '失败', text: '预合并通过 · 模拟业务测试失败' };
    if (check.business === 'pending') return { state: 'pending', label: '等待结果', text: '预合并通过 · 模拟业务测试等待结果' };
    return { state: 'success', label: '通过', text: '预合并与模拟业务测试均通过' };
  }

  class View {
    constructor({ platform, host, readActor, readBranch, switchActor, onAction, beforeOpen, onCommand, onUndo, canUndo, readUndo }) {
      Object.assign(this, { platform, host, readActor, readBranch, switchActor, onAction, beforeOpen, onCommand, onUndo, canUndo, readUndo });
      this.selected = null; this.tab = 'conversation'; this.creating = false; this.createStep = 'compare'; this.filter = 'open'; this.previewTab = 'files';
      this.draftBuckets = {}; this.composeBuckets = {}; this.composeRouteBuckets = {}; this.lastCreatePreview = null;

      this.identity = input('select', 'pr-actor');
      options(this.identity, Object.entries(names).map(([key, role]) => [key, role.button]), readActor());
      this.identity.setAttribute('aria-label', 'PR 操作身份');
      this.identity.addEventListener('change', () => { switchActor(this.identity.value); this.update(); });

      this.undo = button('撤销上一步', () => onUndo());
      this.undo.id = 'pr-undo';
      this.undoPreview = make('span', 'pr-undo-preview'); this.undoPreview.id = 'pr-undo-preview';
      this.undoCloseNote = make('span', 'pr-undo-close-note', '撤销后将关闭仓库窗口');
      this.undoCloseNote.id = 'pr-undo-close-note';
      this.undoCloseNote.hidden = true;
      this.undo.setAttribute('aria-describedby', this.undoPreview.id);

      this.feedback = make('p', 'pr-feedback'); this.feedback.id = 'pr-feedback'; this.feedback.setAttribute('role', 'status');
      const top = make('div', 'pr-top');
      top.append(this.feedback);

      this.protection = input('input', 'pr-protection'); this.protection.type = 'checkbox';
      this.protection.addEventListener('change', () => this.act('protection', { enabled: this.protection.checked }, '设置分支保护'));
      this.protectionNote = make('span', 'pr-muted');
      this.projectSettings = make('details', 'pr-project-settings');
      this.projectSettings.id = 'pr-project-settings';
      this.settingsSummary = make('summary', '', '项目设置');
      this.settingsSummary.id = 'pr-settings-summary';
      const settingsBody = make('div', 'pr-settings-body');
      settingsBody.append(label('保护 main / dev：禁止直接推送，必须通过合并请求', this.protection), this.protectionNote);
      this.projectSettings.append(this.settingsSummary, settingsBody);

      // 顶部紧凑练习模拟栏：将身份切换、撤销预览与折叠项目设置与下方 GitLab 内容区隔离。
      const actorField = label('当前身份', this.identity);
      actorField.classList.add('pr-sim-actor');
      const undoGroup = make('div', 'pr-sim-undo');
      undoGroup.append(this.undo, this.undoPreview, this.undoCloseNote);
      this.simBar = make('div', 'pr-sim-bar');
      this.simBar.id = 'pr-sim-bar';
      this.simBar.setAttribute('aria-label', '练习模拟控制栏');
      this.simBar.append(make('span', 'pr-sim-tag', '练习模拟'), actorField, undoGroup, this.projectSettings);

      this.body = make('main', 'pr-body');
      this.listPage = make('section', 'pr-page pr-list-page');
      this.listBar = make('div', 'pr-page-bar');
      this.filterTabs = make('nav', 'pr-filter-tabs');
      this.filterTabs.setAttribute('aria-label', '筛选合并请求状态');
      this.newFromList = button('＋ 新建合并请求', () => this.startCreate(), 'button primary small');
      this.newFromList.id = 'pr-new';
      this.listBar.append(this.filterTabs, this.newFromList);
      this.list = make('div', 'pr-list'); this.list.id = 'pr-list';
      this.listPage.append(this.listBar, this.list);

      this.createPage = make('section', 'pr-page pr-create-page');
      this.buildCreateForm();

      this.detailPage = make('section', 'pr-page pr-detail-page');
      this.detailPage.id = 'pr-detail';

      this.body.append(this.listPage, this.createPage, this.detailPage);

      this.panel = make('section', 'pr-panel');
      this.panel.id = 'pr-panel';
      this.panel.setAttribute('aria-label', '合并请求工作台');
      this.panel.append(top, this.body);

      if (host) {
        this.dialog = host.dialog;
        this.scroller = this.panel;
        this.closeButton = host.closeButton;
        this.trigger = host.trigger;
        const mounted = host.mountExtension({
          id: 'pr',
          tabId: 'repo-tab-pr',
          label: '⑂ 合并请求',
          panel: this.panel,
          simBar: this.simBar,
          onShow: () => {
            this.feedback.textContent = '';
            this.update();
            this.focusPage(this.currentMode());
          },
          onClose: () => { this.feedback.textContent = ''; },
          renderBanner: (container, snapshot) => this.renderCodeBanner(container, snapshot)
        });
        this.tabButton = mounted.tabButton;
      } else {
        this.trigger = button('合并请求', () => this.open(), 'button quiet');
        this.trigger.id = 'pr-open'; this.trigger.setAttribute('aria-controls', 'pr-dialog'); this.trigger.setAttribute('aria-haspopup', 'dialog');
        document.getElementById('help-button').before(this.trigger);
        this.dialog = make('dialog', 'pr-dialog'); this.dialog.id = 'pr-dialog';
        this.dialog.setAttribute('aria-labelledby', 'pr-title');
        this.scroller = this.dialog;
        const header = make('header', 'pr-header');
        const brand = make('div', 'pr-brand');
        const title = make('h2', '', '合并请求'); title.id = 'pr-title';
        brand.append(make('span', 'pr-brand-mark', 'MR'), title, make('span', 'pr-brand-sub', 'GitLab MR 协作工作台'));
        this.closeButton = button('关闭', () => this.dialog.close());
        header.append(brand, this.closeButton);
        top.prepend(header);
        this.panel.insertBefore(this.simBar, this.body);
        this.dialog.append(this.panel);
        this.dialog.addEventListener('close', () => this.trigger.focus({ preventScroll: true }));
        this.dialog.addEventListener('click', event => {
          if (event.target !== this.dialog) return;
          const box = this.dialog.getBoundingClientRect();
          if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) this.dialog.close();
        });
        document.body.append(this.dialog);
      }
    }

    buildCreateForm() {
      const bar = make('div', 'pr-page-bar');
      const left = make('div', 'pr-bar-left');
      left.append(button('← 返回列表', () => this.openList()), make('h3', '', '新建合并请求'));
      this.createStepRail = make('div', 'pr-step-rail');
      this.createStepRail.setAttribute('aria-label', '新建合并请求步骤');
      this.stepCompareBadge = make('span', 'pr-step-item', '1 选择并比较分支');
      this.stepComposeBadge = make('span', 'pr-step-item', '2 填写合并请求');
      this.createStepRail.append(this.stepCompareBadge, this.stepComposeBadge);
      bar.append(left, this.createStepRail);

      // Step 1：选择来源与目标分支并比较，确认有效后再进入填单步，不消耗 MR 编号。
      this.compareSection = make('section', 'pr-create-compare');
      this.compareSection.id = 'pr-create-compare';
      this.source = input('select', 'pr-source'); this.target = input('select', 'pr-target');
      this.sourceTip = make('p', 'pr-branch-tip');
      this.targetTip = make('p', 'pr-branch-tip');
      this.createRouteSummary = make('p', 'pr-route-summary'); this.createRouteSummary.id = 'pr-create-summary';
      this.createRouteAlert = make('div', 'pr-route-alert'); this.createRouteAlert.id = 'pr-create-alert';
      this.createRouteAlert.hidden = true;
      const route = make('div', 'pr-route-card');
      const routeRow = make('div', 'pr-form-row');
      const sourceCol = make('div', 'pr-route-col');
      sourceCol.append(label('来源分支（已推送）', this.source), this.sourceTip);
      const targetCol = make('div', 'pr-route-col');
      targetCol.append(label('目标分支', this.target), this.targetTip);
      routeRow.append(sourceCol, make('span', 'pr-route-arrow', '→'), targetCol);
      const compareActions = make('div', 'pr-actions pr-compare-actions');
      this.compareContinue = button('比较分支并继续', () => {
        if (!this.lastCreatePreview?.ok) return;
        this.createStep = 'compose';
        this.update();
        this.scroller.scrollTop = 0;
        this.focusPage('create');
      }, 'button primary');
      this.compareContinue.id = 'pr-compare-continue';
      compareActions.append(this.compareContinue, button('取消', () => this.openList()));
      route.append(routeRow, this.createRouteSummary, this.createRouteAlert, compareActions);
      this.compareSection.append(route);

      // Step 2：填写合并请求信息；主提交按钮置于人员、合并选项与变更预览之后，避免遗漏关键选项。
      this.form = make('form', 'pr-compose'); this.form.id = 'pr-create-form';
      this.composeBanner = make('div', 'pr-route-card pr-compose-route');
      const composeRouteHead = make('div', 'pr-compose-route-head');
      this.composeRouteText = make('div', 'pr-compose-route-text');
      this.changeBranchesBtn = button('更改分支', () => {
        this.createStep = 'compare';
        this.update();
        this.scroller.scrollTop = 0;
        this.focusPage('create');
      }, 'button quiet small');
      this.changeBranchesBtn.id = 'pr-change-branches';
      composeRouteHead.append(this.composeRouteText, this.changeBranchesBtn);
      this.composeRouteSummary = make('p', 'pr-route-summary'); this.composeRouteSummary.id = 'pr-compose-summary';
      this.composeRouteAlert = make('div', 'pr-route-alert'); this.composeRouteAlert.id = 'pr-compose-alert';
      this.composeRouteAlert.hidden = true;
      this.composeBanner.append(composeRouteHead, this.composeRouteSummary, this.composeRouteAlert);

      const grid = make('div', 'pr-create-grid');
      const main = make('div', 'pr-create-main');
      this.title = input('input', 'pr-create-title', 160);
      this.title.required = true; this.title.placeholder = '简要说明本次修改的目的，例如：feat: 订单提交校验';
      this.titleError = make('p', 'pr-field-error');
      this.titleError.id = 'pr-create-title-error';
      this.titleError.setAttribute('role', 'alert');
      this.titleError.hidden = true;
      this.bodyInput = input('textarea', 'pr-create-body', 4000);
      this.bodyInput.placeholder = '改动背景、实现要点、自测验证方式与结果、需要关注的风险';
      this.draft = input('input', 'pr-create-draft'); this.draft.type = 'checkbox';
      main.append(
        label('标题', this.title),
        this.titleError,
        label('标记为草稿（Draft：暂不送审，准备好后再开启审批）', this.draft),
        label('描述与验证记录', this.bodyInput)
      );

      const aside = make('aside', 'pr-create-aside');
      this.assigneeSelect = input('select', 'pr-create-assignee');
      this.reviewerBox = make('div', 'pr-reviewer-picks');
      this.deleteSourceInput = input('input', 'pr-create-delete-source'); this.deleteSourceInput.type = 'checkbox';
      this.squashInput = input('input', 'pr-create-squash'); this.squashInput.type = 'checkbox';
      this.deleteSourceHint = make('p', 'pr-muted');
      const optionGroup = make('div', 'pr-option-group');
      optionGroup.append(
        make('h4', '', '合并选项'),
        label('合并后自动删除来源分支', this.deleteSourceInput),
        label('合并时默认压缩提交（Squash）', this.squashInput),
        this.deleteSourceHint,
        make('p', 'pr-muted', '只比较共享远程已推送的提交；本地未保存草稿、暂存区和未推送提交不会进入合并请求。')
      );
      aside.append(
        label('经办人（Assignee，跟进责任人）', this.assigneeSelect),
        make('p', 'pr-muted pr-assignee-hint', '经办人用于跟进推进，不自动获得审批或合并权限。'),
        make('h4', '', '指派审核人（Reviewers）'),
        this.reviewerBox,
        optionGroup
      );
      grid.append(main, aside);

      this.createPreview = make('section', 'pr-create-preview');
      this.createPreview.id = 'pr-create-preview';

      const submitBar = make('div', 'pr-actions pr-create-footer');
      this.createSubmit = make('button', 'button primary', '创建合并请求');
      this.createSubmit.type = 'submit';
      this.createSubmit.id = 'pr-create-submit';
      submitBar.append(
        this.createSubmit,
        button('← 返回选择分支', () => {
          this.createStep = 'compare';
          this.update();
          this.scroller.scrollTop = 0;
          this.focusPage('create');
        }),
        button('取消', () => this.openList())
      );

      this.title.addEventListener('input', () => {
        const draft = this.compose;
        draft.title = this.title.value;
        draft.titleTouched = true;
        const isDraft = DRAFT_PREFIX.test(this.title.value);
        this.draft.checked = isDraft;
        draft.draft = isDraft;
        this.syncCreateSubmitState();
      });
      this.draft.addEventListener('change', () => {
        const draft = this.compose;
        draft.draft = this.draft.checked;
        // 显式切换草稿标记即视为已调整当前分支组合的标题/草稿状态，避免重绘时被自动标题覆盖。
        draft.titleTouched = true;
        const baseTitle = stripDraftPrefix(this.title.value);
        this.title.value = this.draft.checked ? (baseTitle ? 'Draft: ' + baseTitle : 'Draft: ') : baseTitle;
        draft.title = this.title.value;
        this.syncCreateSubmitState();
      });
      this.bodyInput.addEventListener('input', () => { this.compose.body = this.bodyInput.value; });
      this.assigneeSelect.addEventListener('change', () => { this.compose.assignee = this.assigneeSelect.value; });
      this.deleteSourceInput.addEventListener('change', () => { this.compose.deleteSource = this.deleteSourceInput.checked; });
      this.squashInput.addEventListener('change', () => { this.compose.squash = this.squashInput.checked; });
      for (const [key, field] of [['source', this.source], ['target', this.target]]) {
        field.addEventListener('change', () => {
          const remoteBranches = this.platform.sim.state.remote.branches;
          if (field.value) {
            this.composeRoute[key] = field.value;
            field.querySelector('option[value=""]')?.remove();
          }
          if (this.source.value && Object.hasOwn(remoteBranches, this.source.value)) this.composeRoute.source = this.source.value;
          if (this.target.value && Object.hasOwn(remoteBranches, this.target.value)) this.composeRoute.target = this.target.value;
          this.syncCreatePreview();
        });
      }
      this.form.addEventListener('submit', event => {
        event.preventDefault();
        if (this.createStep !== 'compose') return;
        const source = this.source.value, target = this.target.value;
        const preview = this.platform.preview(source, target);
        this.lastCreatePreview = preview;
        const titleValue = this.title.value;
        if (!preview.ok || !stripDraftPrefix(titleValue) || titleValue.length > 160) {
          this.syncCreatePreview(preview);
          return;
        }
        const reviewers = [...this.reviewerBox.querySelectorAll('input[type="checkbox"]:checked')].map(box => box.value);
        const result = this.act('create', {
          title: this.title.value, body: this.bodyInput.value, source, target,
          assignee: this.assigneeSelect.value || null,
          draft: this.draft.checked, reviewers, deleteSource: this.deleteSourceInput.checked, squash: this.squashInput.checked
        }, '创建 PR');
        if (result.ok) {
          this.clearComposeDraft(source, target);
          this.selected = result.requestId; this.creating = false; this.createStep = 'compare'; this.tab = 'conversation';
          this.filter = 'open'; this.update();
          this.scroller.scrollTop = 0;
          this.focusPage('detail');
        }
      });

      this.form.append(this.composeBanner, grid, this.createPreview, submitBar);
      this.createPage.append(bar, this.compareSection, this.form);
    }

    isActive() {
      return this.dialog.open && (!this.host || this.host.activeTab === 'pr');
    }

    currentMode() {
      const selectedRequest = this.platform.data.requests.find(item => item.id === this.selected) || null;
      return this.creating ? 'create' : selectedRequest ? 'detail' : 'list';
    }

    open() {
      if (this.host) { this.host.open('pr'); return; }
      if (this.dialog.open) return;
      this.beforeOpen(); this.feedback.textContent = '';
      this.dialog.showModal(); this.update();
    }

    openList() {
      this.creating = false; this.createStep = 'compare'; this.selected = null; this.update();
      this.scroller.scrollTop = 0;
      this.focusPage('list');
    }

    startCreate() {
      this.creating = true; this.createStep = 'compare'; this.update();
      this.scroller.scrollTop = 0;
      this.focusPage('create');
    }

    startCreateFor(source, target) {
      const remoteBranches = this.platform.sim.state.remote.branches;
      const hasSource = Object.hasOwn(remoteBranches, source);
      const hasTarget = Object.hasOwn(remoteBranches, target);
      if (!hasSource || !hasTarget || source === target) {
        this.creating = false; this.createStep = 'compare'; this.selected = null;
        if (this.isActive()) this.update();
        else if (this.host) this.host.open('pr');
        else this.open();
        this.feedback.textContent = !hasSource && !hasTarget
          ? '远程来源分支 ' + source + ' 与目标分支 ' + target + ' 均已不存在，原快捷入口已失效，已返回合并请求列表。'
          : !hasSource
            ? '远程来源分支 ' + source + ' 已不存在，原快捷入口已失效，已返回合并请求列表。'
            : !hasTarget
              ? '远程目标分支 ' + target + ' 已不存在，原快捷入口已失效，请重新选择有效目标分支后再创建。'
              : '来源分支与目标分支相同，无法直接发起合并请求，已返回合并请求列表。';
        this.feedback.classList.add('error');
        this.scroller.scrollTop = 0;
        this.focusPage('list');
        return;
      }
      this.composeRouteBuckets[this.readActor()] = { source, target };
      this.creating = true;
      this.createStep = 'compose';
      if (this.isActive()) {
        this.feedback.textContent = '';
        this.update();
      } else if (this.host) {
        this.host.open('pr');
      } else {
        this.open();
      }
      this.scroller.scrollTop = 0;
      this.focusPage('create');
    }

    openRequest(id) {
      if (!this.platform.data.requests.some(item => item.id === id)) {
        this.creating = false; this.createStep = 'compare'; this.selected = null;
        if (this.isActive()) this.update();
        else if (this.host) this.host.open('pr');
        else this.open();
        this.feedback.textContent = '合并请求 !' + id + ' 已不存在（可能已被撤销或重置），已返回列表。';
        this.feedback.classList.add('error');
        this.scroller.scrollTop = 0;
        this.focusPage('list');
        return;
      }
      this.selected = id; this.creating = false; this.createStep = 'compare'; this.tab = 'conversation';
      // 弹窗已处于 MR 页签时 host.open('pr') 不会重复触发 onShow，须主动重绘详情页并隐藏创建页。
      if (this.isActive()) {
        this.feedback.textContent = '';
        this.update();
      } else if (this.host) {
        this.host.open('pr');
      } else {
        this.open();
      }
      this.scroller.scrollTop = 0;
      this.focusPage('detail');
    }

    /** 终端成功推送功能分支后提供离线快捷入口，不污染纯文本历史复制。 */
    renderPushShortcut(branchName) {
      const remoteBranches = this.platform.sim.state.remote.branches;
      if (!branchName || !Object.hasOwn(remoteBranches, branchName)) return null;
      const openForBranch = this.platform.data.requests.filter(item => item.status === 'open' && item.source === branchName);
      if (openForBranch.length === 1) {
        const mr = openForBranch[0];
        const bar = make('div', 'terminal-mr-shortcut');
        bar.append(make('span', '', '远程分支 ' + branchName + ' 已关联开放合并请求：'));
        const action = button('查看合并请求 !' + mr.id, () => this.openRequest(mr.id), 'terminal-mr-btn');
        action.dataset.mrShortcut = 'open';
        bar.append(action);
        return bar;
      }
      if (openForBranch.length > 1) {
        const bar = make('div', 'terminal-mr-shortcut');
        bar.append(make('span', '', '分支 ' + branchName + ' 已有 ' + openForBranch.length + ' 条开放合并请求：'));
        for (const mr of openForBranch) {
          const action = button('查看 !' + mr.id + '（→ ' + mr.target + '）', () => this.openRequest(mr.id), 'terminal-mr-btn');
          action.dataset.mrShortcut = 'open';
          bar.append(action);
        }
        return bar;
      }
      if (['main', 'dev'].includes(branchName)) return null;
      const target = Object.hasOwn(remoteBranches, 'dev') ? 'dev' : 'main';
      if (!Object.hasOwn(remoteBranches, target) || target === branchName) return null;
      const preview = this.platform.preview(branchName, target);
      if (!preview.ok || !preview.commits.length) return null;
      const bar = make('div', 'terminal-mr-shortcut');
      bar.append(make('span', '', '推送已完成，可直接在离线工作台发起评审：'));
      const action = button('为 ' + branchName + ' 创建合并请求（→ ' + target + '）', () => this.startCreateFor(branchName, target), 'terminal-mr-btn');
      action.dataset.mrShortcut = 'create';
      bar.append(action);
      return bar;
    }

    /** 在「代码」页显示 GitLab 风格推送提示横幅：优先匹配当前浏览分支，再兜底其他分支。 */
    renderCodeBanner(container, snapshot) {
      const remoteBranches = this.platform.sim.state.remote.branches;
      const openRequests = this.platform.data.requests.filter(item => item.status === 'open');
      const currentName = snapshot.ref?.key?.startsWith('branch:') ? snapshot.ref.name : null;

      // 1. 当前浏览分支已有开放 MR 时优先展示，避免在分支 B 上误推分支 A。
      const currentOpen = currentName ? openRequests.filter(item => item.source === currentName) : [];
      if (currentOpen.length === 1) {
        const matched = currentOpen[0];
        const copy = make('div', 'repo-mr-banner-copy');
        copy.append(
          make('span', 'repo-mr-banner-icon', '⑂'),
          make('span', '', '开放合并请求 !' + matched.id + '：' + matched.title + '（'),
          make('code', 'pr-ref', matched.source),
          make('span', '', ' → '),
          make('code', 'pr-ref', matched.target),
          make('span', '', '）')
        );
        const action = button('查看合并请求', () => this.openRequest(matched.id), 'button quiet small');
        action.id = 'repo-banner-open-pr';
        container.append(copy, action);
        return true;
      }
      if (currentOpen.length > 1) {
        const copy = make('div', 'repo-mr-banner-copy');
        copy.append(
          make('span', 'repo-mr-banner-icon', '⑂'),
          make('span', '', '当前分支 '),
          make('code', 'pr-ref', currentName),
          make('span', '', ' 已有 ' + currentOpen.length + ' 条开放合并请求：')
        );
        const actions = make('div', 'repo-mr-banner-actions');
        currentOpen.forEach((mr, index) => {
          const action = button('查看 !' + mr.id + '（→ ' + mr.target + '）', () => this.openRequest(mr.id), 'button quiet small');
          if (index === 0) action.id = 'repo-banner-open-pr';
          actions.append(action);
        });
        container.append(copy, actions);
        return true;
      }

      // 2. 当前浏览分支在远程有待合入提交时，引导为其发起 MR。
      const tryCreateBanner = (source, prefix) => {
        const target = source === 'dev' ? 'main' : Object.hasOwn(remoteBranches, 'dev') && source !== 'dev' ? 'dev' : 'main';
        if (source === target || !Object.hasOwn(remoteBranches, target)) return false;
        const preview = this.platform.preview(source, target);
        if (!preview.ok || !preview.commits.length) return false;
        const copy = make('div', 'repo-mr-banner-copy');
        copy.append(
          make('span', 'repo-mr-banner-icon', '⑂'),
          make('span', '', prefix),
          make('code', 'pr-ref', source),
          make('span', '', ' 领先 '),
          make('code', 'pr-ref', target),
          make('span', '', ' ' + preview.commits.length + ' 个提交（+' + preview.added + ' −' + preview.removed + '）')
        );
        const action = button('发起合并请求', () => this.startCreateFor(source, target), 'button primary small');
        action.id = 'repo-banner-create-pr';
        container.append(copy, action);
        return true;
      };
      if (currentName && Object.hasOwn(remoteBranches, currentName) && tryCreateBanner(currentName, '远程分支 ')) {
        return true;
      }

      // 3. 当前分支无开放 MR 且无待合入提交时，再检查其他远程功能分支候选。
      for (const source of Object.keys(remoteBranches).sort()) {
        if (source === currentName || ['main', 'dev'].includes(source)) continue;
        if (tryCreateBanner(source, '其他远程分支 ')) return true;
      }

      // 4. 兜底展示最近一条开放 MR。
      if (openRequests.length) {
        const matched = openRequests.at(-1);
        const copy = make('div', 'repo-mr-banner-copy');
        copy.append(
          make('span', 'repo-mr-banner-icon', '⑂'),
          make('span', '', '开放合并请求 !' + matched.id + '：' + matched.title + '（'),
          make('code', 'pr-ref', matched.source),
          make('span', '', ' → '),
          make('code', 'pr-ref', matched.target),
          make('span', '', '）' + (openRequests.length > 1 ? '等 ' + openRequests.length + ' 项' : ''))
        );
        const action = button('查看合并请求', () => this.openRequest(matched.id), 'button quiet small');
        action.id = 'repo-banner-open-pr';
        container.append(copy, action);
        return true;
      }
      return false;
    }

    /** 切换列表/发起/详情或重绘移除原按钮时，把键盘焦点保持在弹窗当前页面内，不落回 BODY。 */
    focusPage(mode) {
      if (!this.isActive()) return;
      const target = mode === 'create'
        ? (this.createStep === 'compare' ? this.source : this.title)
        : mode === 'detail'
          ? document.getElementById('pr-back') || this.closeButton
          : this.filterTabs.querySelector('[aria-pressed="true"]') || this.newFromList;
      target?.focus({ preventScroll: true });
    }

    /** 审核草稿按身份和 PR 隔离；创建草稿按身份、来源与目标组合隔离，避免跨分支继承旧标题或自动删除选项。 */
    get drafts() { return this.draftBuckets[this.readActor() + ':' + this.selected] ||= {}; }
    get composeRoute() { return this.composeRouteBuckets[this.readActor()] ||= {}; }
    composeKey(source = this.source?.value || this.composeRoute.source || '', target = this.target?.value || this.composeRoute.target || '', actor = this.readActor()) {
      return JSON.stringify([actor, source, target]);
    }
    get compose() { return this.composeBuckets[this.composeKey()] ||= {}; }
    clearComposeDraft(source, target, actor = this.readActor()) {
      delete this.composeBuckets[this.composeKey(source, target, actor)];
    }

    /** 深复制嵌套草稿，防止后续输入污染撤销快照；平台数据已在模拟器状态中。 */
    capture() {
      return { selected: this.selected, tab: this.tab, creating: this.creating, createStep: this.createStep, filter: this.filter, previewTab: this.previewTab,
        draftBuckets: structuredClone(this.draftBuckets), composeBuckets: structuredClone(this.composeBuckets),
        composeRouteBuckets: structuredClone(this.composeRouteBuckets),
        open: this.dialog.open, hostTab: this.host?.activeTab || 'pr' };
    }

    restore(snapshot) {
      if (!snapshot) return this.reset();
      Object.assign(this, { selected: snapshot.selected, tab: snapshot.tab, creating: snapshot.creating,
        createStep: snapshot.createStep || 'compare',
        filter: snapshot.filter || 'open', previewTab: snapshot.previewTab || 'files',
        draftBuckets: structuredClone(snapshot.draftBuckets), composeBuckets: structuredClone(snapshot.composeBuckets),
        composeRouteBuckets: structuredClone(snapshot.composeRouteBuckets || {}) });
      this.feedback.textContent = '';
      if (snapshot.open) {
        if (this.host) {
          this.host.selectTab(snapshot.hostTab || 'pr', false);
          if (!this.dialog.open) {
            document.body.classList.add('repository-browser-open');
            this.dialog.showModal();
          }
        } else if (!this.dialog.open) {
          this.dialog.showModal();
        }
      } else if (this.dialog.open) {
        this.dialog.close();
      }
    }

    reset() {
      this.selected = null; this.tab = 'conversation'; this.creating = false; this.createStep = 'compare'; this.filter = 'open'; this.previewTab = 'files';
      this.draftBuckets = {}; this.composeBuckets = {}; this.composeRouteBuckets = {}; this.lastCreatePreview = null;
      this.feedback.textContent = '';
      if (this.dialog.open) this.dialog.close();
    }

    act(action, payload, caption) {
      const scoped = !['protection', 'create'].includes(action);
      const request = scoped && this.platform.data.requests.find(item => item.id === this.selected);
      // 若调用方显式绑定了查看版本（如审核草稿或快捷批准），保留其版本供平台校验，不被最新引用覆盖。
      const version = payload.version !== undefined ? payload.version : request ? { head: request.head, base: request.base } : null;
      const result = this.onAction(action, scoped ? { id: this.selected, ...payload, version } : payload, caption);
      this.feedback.textContent = result.output;
      this.feedback.classList.toggle('error', !result.ok);
      return result;
    }

    /** 撤销回到模态窗口时保留可操作焦点；关闭窗口的撤销由主终端接管反馈。 */
    announceUndo(message) {
      if (!this.dialog.open) return false;
      if (this.isActive()) {
        this.feedback.textContent = message; this.feedback.classList.remove('error');
      }
      (this.undo.disabled ? this.closeButton : this.undo).focus({ preventScroll: true });
      return true;
    }

    fieldDraft(key, caption, maximum = 2000, storageKey = key) {
      const field = input('textarea', 'pr-' + key, maximum);
      field.value = this.drafts[storageKey] || '';
      field.addEventListener('input', () => { this.drafts[storageKey] = field.value; });
      return { field, group: label(caption, field) };
    }

    update() {
      const data = this.platform.data, actor = this.readActor();
      const openCount = data.requests.filter(request => request.status === 'open').length;
      if (this.host) {
        this.trigger.textContent = '代码仓库' + (openCount ? '（' + openCount + ' 开放）' : '') + (data.protected ? ' · 已保护' : '');
        this.tabButton.textContent = '⑂ 合并请求' + (openCount ? '（' + openCount + '）' : '');
      } else {
        this.trigger.textContent = '合并请求' + (openCount ? '（' + openCount + ' 开放）' : '') + (data.protected ? ' · 已保护' : '');
      }
      this.identity.value = actor; this.protection.checked = data.protected; this.protection.disabled = actor !== 'integrator';
      this.settingsSummary.textContent = data.protected ? '项目设置 · 已保护' : '项目设置';
      this.settingsSummary.classList.toggle('is-protected', data.protected);
      this.protectionNote.textContent = actor !== 'integrator' ? '切换合并负责人配置分支保护。' : '合并请求始终要求审批、讨论解决、分支同步及检查通过。';
      const undoText = this.readUndo();
      this.undo.disabled = !this.canUndo();
      this.undo.title = undoText;
      this.undoPreview.title = undoText;
      this.undoPreview.textContent = undoText;
      // 超长命令在紧凑限高预览内折叠滚动时，单独保留可见的关窗提示，避免关键后果被挤到折叠区外。
      this.undoCloseNote.hidden = !(undoText.length > 80 && undoText.includes('关闭仓库窗口'));
      if (!this.isActive()) return;

      const selectedRequest = data.requests.find(item => item.id === this.selected) || null;
      if (!selectedRequest) this.selected = null;
      const mode = this.creating ? 'create' : selectedRequest ? 'detail' : 'list';
      this.listPage.hidden = mode !== 'list';
      this.createPage.hidden = mode !== 'create';
      this.detailPage.hidden = mode !== 'detail';
      if (mode === 'list') this.renderList(data, actor);
      else if (mode === 'create') this.renderCreate(actor);
      else this.renderDetail(selectedRequest, actor);
      if (!this.dialog.contains(document.activeElement)) this.focusPage(mode);
    }

    /** 精准计算当前身份的待审队列：排除草稿、作者本人、未指派及已完成当前版本审核（含同版要求修改）的请求。 */
    needsMyReview(request, actor, getView) {
      if (request.status !== 'open' || request.draft || request.author === actor) return false;
      if (!(request.reviewers || []).includes(actor)) return false;
      const review = this.latestReviews(request).get(actor);
      if (!review) return true;
      if (review.decision === 'changes') {
        if (!request.head) return false;
        const view = getView(request);
        if (!view.mergeBase || !view.commits.length) return false;
        return review.head !== request.head || review.mergeBase !== view.mergeBase;
      }
      if (review.decision === 'approve') {
        if (review.dismissed || !request.head || review.head !== request.head) return true;
        const view = getView(request);
        return !view.mergeBase || review.mergeBase !== view.mergeBase;
      }
      return false;
    }

    renderList(data, actor) {
      // 同一渲染周期内按 MR 编号缓存 inspect，避免待审统计与列表行重复计算 diff。
      const inspected = new Map();
      const getView = request => {
        if (!inspected.has(request.id)) inspected.set(request.id, this.platform.inspect(request));
        return inspected.get(request.id);
      };
      const reviewQueue = data.requests.filter(request => this.needsMyReview(request, actor, getView));
      const counts = {
        open: data.requests.filter(r => r.status === 'open').length,
        review: reviewQueue.length,
        merged: data.requests.filter(r => r.status === 'merged').length,
        closed: data.requests.filter(r => r.status === 'closed').length,
        all: data.requests.length
      };
      this.filterTabs.replaceChildren(...[['open', '开放'], ['review', '待我审核'], ['merged', '已合并'], ['closed', '已关闭'], ['all', '全部']].map(([key, caption]) => {
        const tab = button(caption + ' ' + counts[key], () => {
          this.filter = key; this.update();
          this.focusPage('list');
        }, 'pr-filter-tab');
        tab.setAttribute('aria-pressed', String(this.filter === key));
        return tab;
      }));
      const requests = (this.filter === 'review'
        ? reviewQueue
        : data.requests.filter(request => this.filter === 'all' || request.status === this.filter)
      ).slice().reverse();
      this.list.replaceChildren(...requests.map(request => {
        const view = getView(request);
        const summary = request.status === 'open'
          ? this.platform.eligibility(request, actor, 'merge', view)
          : view;
        const latest = this.latestReviews(request);
        const hasChanges = [...latest.values()].some(review => review.decision === 'changes');
        const unresolved = request.comments.filter(item => item.thread && !item.resolved).length;
        const pipe = pipelineSummary(request.checks);
        const row = make('button', 'pr-list-row');
        row.type = 'button';
        row.addEventListener('click', () => {
          this.selected = request.id; this.creating = false; this.tab = 'conversation'; this.update();
          this.scroller.scrollTop = 0;
          this.focusPage('detail');
        });
        const left = make('div', 'pr-list-main');
        const headline = make('div', 'pr-list-headline');
        headline.append(
          make('span', 'pr-status ' + statusKind(request), stateName(request)),
          make('strong', 'pr-list-title', '!' + request.id + ' ' + request.title)
        );
        const meta = make('p', 'pr-list-meta');
        const reviewerNames = (request.reviewers || []).map(actorName).join('、');
        meta.append(
          make('span', '', actorName(request.author) + ' 发起 · '),
          make('code', 'pr-ref', request.source), make('span', '', ' → '), make('code', 'pr-ref', request.target),
          make('span', '', reviewerNames ? ' · 审核人：' + reviewerNames : '')
        );
        left.append(headline, meta);

        const right = make('div', 'pr-list-badges');
        if (request.status === 'open') {
          if (hasChanges) right.append(make('span', 'pr-check-badge failure', '要求修改'));
          right.append(make('span', 'pr-mini-pill ' + (!hasChanges && summary.approvals.length ? 'success' : ''), '批准 ' + summary.approvals.length + '/1'));
          if (summary.conflict) right.append(make('span', 'pr-check-badge failure', '有冲突'));
          if (unresolved) right.append(make('span', 'pr-mini-pill warning', unresolved + ' 待解决'));
          right.append(make('span', 'pr-check-badge ' + pipe.state, 'CI ' + pipe.label));
        } else if (request.status === 'merged') {
          right.append(make('span', 'pr-mini-pill merged', strategyLabel(request.merged.strategy)));
        }
        right.append(statNode(summary.added, summary.removed));
        row.append(left, right);
        return row;
      }));
      if (!requests.length) {
        const empty = make('div', 'pr-empty');
        empty.append(
          make('strong', '', this.filter === 'open' ? '暂无开放中的合并请求' : this.filter === 'review' ? '当前身份暂无待审核的合并请求' : '当前筛选下暂无合并请求'),
          make('p', 'pr-muted', this.filter === 'review'
            ? '只有已指派当前身份、非草稿且当前轮尚未提交审核结论的开放合并请求会出现在此处。'
            : '先在功能分支完成 commit 并 git push -u origin <分支>，再点击右上角「新建合并请求」。')
        );
        this.list.append(empty);
      }
    }

    renderCreate(actor) {
      const remoteBranches = this.platform.sim.state.remote.branches;
      const branches = Object.keys(remoteBranches).sort().map(name => [name, name]);
      const current = this.readBranch();
      const defaultSource = current && current !== 'main' && current !== 'dev' && Object.hasOwn(remoteBranches, current)
        ? current : branches.find(([name]) => !['main', 'dev'].includes(name))?.[0] || branches[0]?.[0] || '';
      const route = this.composeRoute;
      const missingSource = Boolean(route.source && !Object.hasOwn(remoteBranches, route.source));
      const missingTarget = Boolean(route.target && !Object.hasOwn(remoteBranches, route.target));
      const sourceValue = missingSource ? '' : (route.source || defaultSource);
      const defaultTarget = Object.hasOwn(remoteBranches, 'dev') && sourceValue !== 'dev'
        ? 'dev'
        : Object.hasOwn(remoteBranches, 'main') && sourceValue !== 'main'
          ? 'main'
          : (branches.find(([name]) => name !== sourceValue)?.[0] || branches[0]?.[0] || '');
      const targetValue = missingTarget ? '' : (route.target || defaultTarget);
      const sourceRows = missingSource
        ? [['', '原来源分支 ' + route.source + ' 已删除，请重新选择'], ...branches]
        : branches;
      const targetRows = missingTarget
        ? [['', '原目标分支 ' + route.target + ' 已删除，请重新选择'], ...branches]
        : branches;
      options(this.source, sourceRows, sourceValue);
      options(this.target, targetRows, targetValue);
      // 已选来源或目标在远程消失时，不静默替换成排序首项，而是强制退回比较步并阻断提交直到重新选择。
      if (missingSource || missingTarget) {
        this.createStep = 'compare';
      } else {
        route.source = this.source.value;
        route.target = this.target.value;
      }

      const isCompare = this.createStep === 'compare';
      this.compareSection.hidden = !isCompare;
      this.form.hidden = isCompare;
      this.stepCompareBadge.classList.toggle('is-active', isCompare);
      this.stepCompareBadge.classList.toggle('is-done', !isCompare);
      this.stepComposeBadge.classList.toggle('is-active', !isCompare);

      const draft = this.compose;
      options(this.assigneeSelect, [['', '未指派'], ...Object.entries(names).map(([key, role]) => [key, role.button])],
        draft.assignee !== undefined ? (draft.assignee || '') : actor);
      const selectedReviewers = Array.isArray(draft.reviewers)
        ? draft.reviewers.filter(item => item !== actor && Object.hasOwn(names, item))
        : (actor === 'integrator' ? [] : ['integrator']);
      this.reviewerBox.replaceChildren(...Object.keys(names).filter(item => item !== actor).map(candidate => {
        const box = make('input'); box.type = 'checkbox'; box.value = candidate;
        box.id = 'pr-pick-reviewer-' + candidate;
        box.checked = selectedReviewers.includes(candidate);
        box.addEventListener('change', () => {
          this.compose.reviewers = [...this.reviewerBox.querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value);
        });
        const row = make('label', 'pr-check-option');
        row.append(box, actorBadge(candidate));
        return row;
      }));

      this.bodyInput.value = draft.body || '';
      this.draft.checked = Boolean(draft.draft);
      this.squashInput.checked = Boolean(draft.squash);
      this.syncCreatePreview();
    }

    syncCreateSubmitState() {
      const ok = Boolean(this.lastCreatePreview?.ok);
      const titleValue = this.title.value;
      const tooLong = titleValue.length > 160;
      this.titleError.hidden = !tooLong;
      this.titleError.textContent = tooLong
        ? '当前标题共 ' + titleValue.length + ' 个字符（含草稿前缀），超过平台 160 字符上限，请精简标题或取消草稿标记后再创建。'
        : '';
      this.compareContinue.disabled = !ok;
      this.createSubmit.disabled = !ok || !stripDraftPrefix(titleValue) || tooLong;
    }

    renderRouteAlert(container, source, target, preview) {
      container.replaceChildren();
      container.hidden = true;
      container.classList.remove('is-error', 'is-info');
      const openRequests = this.platform.data.requests.filter(item => item.status === 'open');
      const samePair = openRequests.find(item => item.source === source && item.target === target);
      if (samePair) {
        container.classList.add('is-error');
        container.append(
          make('span', '', '相同来源与目标已有开放合并请求 !' + samePair.id + '：' + samePair.title),
          button('查看合并请求 !' + samePair.id, () => this.openRequest(samePair.id), 'button quiet small')
        );
        container.lastElementChild.id = container === this.createRouteAlert ? 'pr-open-duplicate' : 'pr-compose-open-duplicate';
        container.hidden = false;
        return;
      }
      const otherTargets = openRequests.filter(item => item.source === source && item.target !== target);
      if (preview.ok && otherTargets.length) {
        container.classList.add('is-info');
        const listText = otherTargets.map(item => '!' + item.id + '（→ ' + item.target + '）').join('、');
        container.append(make('span', '', '提示：来源分支 ' + source + ' 已有指向其他目标的开放合并请求 ' + listText + '；确需向 ' + target + ' 分别合入可继续创建。'));
        for (const mr of otherTargets) {
          container.append(button('查看 !' + mr.id, () => this.openRequest(mr.id), 'button quiet small'));
        }
        container.hidden = false;
      }
    }

    syncCreatePreview(precomputed = null) {
      const source = this.source.value, target = this.target.value;
      const remote = this.platform.sim.state.remote;
      const missingSourceName = !source && this.composeRoute.source && !Object.hasOwn(remote.branches, this.composeRoute.source)
        ? this.composeRoute.source : '';
      const missingTargetName = !target && this.composeRoute.target && !Object.hasOwn(remote.branches, this.composeRoute.target)
        ? this.composeRoute.target : '';
      const tipFor = (branch, missingName) => {
        if (missingName) return '原分支 ' + missingName + ' 已在远程删除，请重新选择有效分支';
        const id = remote.branches[branch];
        const commit = id && remote.commits[id];
        return commit ? '最新提交 ' + commit.id + ' · ' + commit.message.split(/\r?\n/)[0] : '未在远程找到该分支';
      };
      this.sourceTip.textContent = tipFor(source, missingSourceName);
      this.targetTip.textContent = tipFor(target, missingTargetName);
      this.composeRouteText.replaceChildren(
        make('code', 'pr-ref', source || '未选择'),
        make('span', 'pr-route-arrow', ' → '),
        make('code', 'pr-ref', target || '未选择')
      );

      const draft = this.compose;
      const protectedSource = ['main', 'dev'].includes(source);
      this.deleteSourceInput.disabled = protectedSource;
      this.deleteSourceInput.checked = protectedSource ? false : Boolean(draft.deleteSource);
      this.deleteSourceHint.textContent = protectedSource ? '公共分支 main / dev 不会在合并后自动删除。' : '';

      const preview = precomputed || this.platform.preview(source, target);
      this.lastCreatePreview = preview;
      const missingNotice = missingSourceName && missingTargetName
        ? '原来源分支 ' + missingSourceName + ' 与原目标分支 ' + missingTargetName + ' 均已在远程删除，请重新选择有效分支后再继续。'
        : missingSourceName
          ? '原来源分支 ' + missingSourceName + ' 已在远程删除，请重新选择有效来源分支后再继续。'
          : missingTargetName
            ? '原目标分支 ' + missingTargetName + ' 已在远程删除，请重新选择有效目标分支后再继续。'
            : '';
      const summaryText = missingNotice || (!preview.ok
        ? preview.error
        : [
            '将把 ' + preview.commits.length + ' 个提交、' + preview.files.length + ' 个文件（+' + preview.added + ' −' + preview.removed + '）合并至 ' + target,
            preview.conflict
              ? preview.conflict + '（创建后需在作者分支合并最新 ' + target + ' 解决）'
              : preview.behind
                ? '来源分支落后于 ' + target + '，合并前需同步目标分支'
                : ''
          ].filter(Boolean).join(' · '));

      for (const summaryEl of [this.createRouteSummary, this.composeRouteSummary]) {
        summaryEl.classList.toggle('is-error', !preview.ok);
        summaryEl.classList.toggle('is-warning', preview.ok && Boolean(preview.behind || preview.conflict));
        summaryEl.textContent = summaryText;
      }
      this.renderRouteAlert(this.createRouteAlert, source, target, preview);
      this.renderRouteAlert(this.composeRouteAlert, source, target, preview);

      // 仅在作者尚未手动改写该分支组合的标题时自动预填，并尊重草稿标记联动。
      if (draft.titleTouched) {
        this.title.value = draft.title ?? '';
      } else {
        const auto = preview.ok ? suggestTitle(preview, source) : '';
        this.title.value = draft.draft ? (auto ? 'Draft: ' + auto : 'Draft: ') : auto;
      }
      this.draft.checked = Boolean(draft.draft) || DRAFT_PREFIX.test(this.title.value);
      this.syncCreateSubmitState();

      this.createPreview.replaceChildren();
      if (!preview.mergeBase || !preview.commits.length) return;
      const bar = make('div', 'pr-preview-bar');
      bar.append(make('h4', '', '变更预览'));
      const tabs = make('div', 'pr-tabs pr-preview-tabs');
      for (const [key, caption] of [['files', '文件变化（' + preview.files.length + '）'], ['commits', '提交（' + preview.commits.length + '）']]) {
        const tab = button(caption, () => { this.previewTab = key; this.syncCreatePreview(); });
        tab.setAttribute('aria-pressed', String(this.previewTab === key));
        tabs.append(tab);
      }
      bar.append(tabs, statNode(preview.added, preview.removed));
      this.createPreview.append(bar);
      if (this.previewTab === 'commits') {
        const list = make('div', 'pr-commit-list');
        // 视图层按新到旧倒序展示提交，保持 inspect().commits 正序不被破坏。
        for (const commit of [...preview.commits].reverse()) {
          const row = make('div', 'pr-commit-row');
          row.append(make('code', 'pr-ref', commit.id), make('span', 'pr-commit-msg', commit.message), make('code', 'pr-muted', commit.hash));
          list.append(row);
        }
        this.createPreview.append(list);
      } else {
        const diff = make('div', 'pr-diff');
        root.GitGraphViewer.renderCommit(diff, remote.commits[preview.head], { commits: remote.commits, remote }, { compareBase: preview.mergeBase });
        this.createPreview.append(diff);
      }
    }

    renderDetail(request, actor) {
      this.detailPage.replaceChildren();
      const view = this.platform.inspect(request);
      const mutable = request.status === 'open', owner = actor === request.author || actor === 'integrator';
      const pipe = pipelineSummary(request.checks);

      const navBar = make('div', 'pr-page-bar pr-detail-nav');
      const leftNav = make('div', 'pr-bar-left');
      const back = button('← 返回列表', () => this.openList());
      back.id = 'pr-back';
      leftNav.append(back, make('span', 'pr-muted', '合并请求 !' + request.id));
      const rightNav = make('div', 'pr-actions');
      if (mutable && owner) {
        rightNav.append(
          button(request.draft ? '准备好审核' : '转为草稿', () => this.act('draft', { draft: !request.draft }, '更新草稿状态')),
          button('关闭 PR', () => this.act('close', {}, '关闭 PR'))
        );
      }
      if (request.status === 'closed' && owner && this.closedState(request).canReopen) {
        rightNav.append(button('重新打开', () => this.act('reopen', {}, '重开 PR')));
      }
      if (this.host && Object.hasOwn(this.platform.sim.state.remote.branches, request.source)) {
        const browseCode = button('浏览分支代码', () => this.host.openBranch('remote', request.source), 'button quiet small');
        browseCode.id = 'pr-view-code';
        rightNav.append(browseCode);
      }
      const createShortcut = button('＋ 新建合并请求', () => this.startCreate(), 'button quiet small');
      createShortcut.id = 'pr-new-detail';
      rightNav.append(createShortcut);
      navBar.append(leftNav, rightNav);
      this.detailPage.append(navBar);

      const title = make('h3', 'pr-detail-title', request.title + ' !' + request.id); title.id = 'pr-request-title';
      const meta = make('p', 'pr-meta');
      meta.append(
        make('span', 'pr-status ' + statusKind(request), stateName(request)),
        make('span', '', actor === request.author ? '你发起' : actorName(request.author) + ' 发起'),
        make('span', '', '请求将'), make('code', 'pr-ref', request.source),
        make('span', '', '合并至'), make('code', 'pr-ref', request.target),
        make('span', 'pr-muted', (request.head || '已删除') + ' / ' + (request.base || '已删除'))
      );
      this.detailPage.append(title, meta);

      const tabs = make('nav', 'pr-tabs');
      tabs.setAttribute('aria-label', 'PR 详情');
      const tabDefs = [
        ['conversation', '概览'],
        ['commits', '提交（' + view.commits.length + '）'],
        ['checks', '流水线 · ' + pipe.label],
        ['files', '文件变化（' + view.files.length + '）']
      ];
      for (const [key, caption] of tabDefs) {
        const tab = button(caption, () => this.selectTab(key));
        tab.id = 'pr-tab-' + key;
        tab.setAttribute('aria-pressed', String(this.tab === key));
        if (key === 'checks') tab.classList.add('pr-tab-check-' + pipe.state);
        tabs.append(tab);
      }
      this.detailPage.append(tabs);

      if (this.tab === 'files') return this.renderFiles(request, actor, view);

      const grid = make('div', 'pr-detail-grid');
      const main = make('div', 'pr-detail-main');
      const side = this.renderSidebar(request, actor, view);
      grid.append(main, side);
      this.detailPage.append(grid);

      if (this.tab === 'checks') return this.renderChecks(main, request, actor);
      if (this.tab === 'commits') return this.renderCommits(main, view);
      this.renderOverview(main, request, actor, view);
    }

    /** 切换详情分区时将焦点放回新分区入口，避免重绘后焦点落回整个弹窗。 */
    selectTab(key) {
      if (this.tab === key) return;
      this.tab = key;
      this.update();
      document.getElementById('pr-tab-' + key)?.focus({ preventScroll: true });
      this.scroller.scrollTop = 0;
    }

    latestReviews(request) {
      const latest = new Map();
      request.reviews.filter(review => review.decision !== 'comment').forEach(review => latest.set(review.actor, review));
      return latest;
    }

    closedState(request) {
      const state = this.platform.reopenState(request);
      if (state.reason === 'missing-both') {
        return { canReopen: false, message: '该合并请求已关闭，远程来源分支与目标分支均已删除，无法重新打开。' };
      }
      if (state.reason === 'missing-source') {
        return { canReopen: false, message: '该合并请求已关闭，远程来源分支 ' + request.source + ' 已删除，无法重新打开。' };
      }
      if (state.reason === 'missing-target') {
        return { canReopen: false, message: '该合并请求已关闭，远程目标分支 ' + request.target + ' 已删除，无法重新打开。' };
      }
      if (state.reason === 'merged-externally') {
        return { canReopen: false, message: '该合并请求已关闭，来源提交已通过其他路径合入目标分支，无法重新打开。' };
      }
      if (state.reason === 'no-commits') {
        return { canReopen: false, message: '该合并请求已关闭，来源当前没有尚未合入目标的提交，无法重新打开。' };
      }
      if (state.reason === 'duplicate') {
        return { canReopen: false, message: '该合并请求已关闭，相同来源与目标已有开放合并请求 !' + state.duplicateId + '。' };
      }
      return { canReopen: true, message: '该合并请求已关闭，远程来源分支与提交仍保留。' };
    }

    renderSidebar(request, actor, view) {
      const aside = make('aside', 'pr-meta-sidebar');
      const owner = actor === request.author || actor === 'integrator';
      const latest = this.latestReviews(request);
      const assigned = request.reviewers || [];
      const renderReviewerRow = member => {
        const review = latest.get(member);
        let state = 'idle', caption = '待审核';
        if (review) {
          const stale = review.dismissed || !request.head || !view.mergeBase || review.head !== request.head || review.mergeBase !== view.mergeBase;
          if (review.decision === 'changes') { state = 'failure'; caption = '要求修改'; }
          else if (stale) { state = 'pending'; caption = '批准已失效'; }
          else { state = 'success'; caption = '已批准'; }
        }
        const row = make('div', 'pr-side-reviewer');
        row.append(actorBadge(member), make('span', 'pr-check-badge ' + state, caption));
        return row;
      };

      const authorBlock = make('div', 'pr-side-block');
      authorBlock.append(make('h5', '', '发起人'), actorBadge(request.author));

      const assigneeBlock = make('div', 'pr-side-block pr-side-assignee');
      assigneeBlock.append(make('h5', '', '经办人（Assignee）'));
      if (request.assignee && Object.hasOwn(names, request.assignee)) {
        assigneeBlock.append(actorBadge(request.assignee));
      } else {
        assigneeBlock.append(make('p', 'pr-muted', '未指派'));
      }
      assigneeBlock.append(make('p', 'pr-muted', '跟进责任人，不自动赋予审批或合并权'));
      if (request.status === 'open' && owner) {
        const editAssignee = make('details', 'pr-side-edit-assignee');
        editAssignee.append(make('summary', '', '调整经办人'));
        const pick = input('select', 'pr-side-assignee-select');
        options(pick, [['', '未指派'], ...Object.entries(names).map(([key, role]) => [key, role.button])], request.assignee || '');
        editAssignee.append(pick, button('保存经办人', () => {
          this.act('assignee', { assignee: pick.value || null }, '更新经办人');
        }));
        assigneeBlock.append(editAssignee);
      }

      const reviewerBlock = make('div', 'pr-side-block pr-side-assigned');
      reviewerBlock.append(make('h5', '', '审核人（Reviewers）'));
      if (!assigned.length) {
        reviewerBlock.append(make('p', 'pr-muted', '未指定，任意其他身份均可审核'));
      } else {
        for (const member of assigned) reviewerBlock.append(renderReviewerRow(member));
      }
      if (request.status === 'open' && owner) {
        const editReviewers = make('details', 'pr-side-edit');
        editReviewers.append(make('summary', '', '调整审核人'));
        const picks = make('div', 'pr-reviewer-picks');
        for (const candidate of Object.keys(names).filter(item => item !== request.author)) {
          const box = make('input'); box.type = 'checkbox'; box.value = candidate;
          box.checked = assigned.includes(candidate);
          const row = make('label', 'pr-check-option');
          row.append(box, make('span', '', actorName(candidate)));
          picks.append(row);
        }
        editReviewers.append(picks, button('保存审核人', () => {
          const next = [...picks.querySelectorAll('input[type="checkbox"]:checked')].map(el => el.value);
          this.act('reviewers', { reviewers: next }, '更新审核人');
        }));
        reviewerBlock.append(editReviewers);
      }

      const otherReviewers = [...latest.keys()].filter(member => !assigned.includes(member));
      const historyBlock = otherReviewers.length ? make('div', 'pr-side-block pr-side-history') : null;
      if (historyBlock) {
        historyBlock.append(make('h5', '', '其他已参与审核'));
        for (const member of otherReviewers) historyBlock.append(renderReviewerRow(member));
      }

      const diffBlock = make('div', 'pr-side-block');
      diffBlock.append(make('h5', '', '变更统计'), make('p', 'pr-side-stat', view.commits.length + ' 个提交 · ' + view.files.length + ' 个文件'), statNode(view.added, view.removed));

      const branchBlock = make('div', 'pr-side-block');
      branchBlock.append(
        make('h5', '', '分支与保护'),
        make('p', 'pr-side-stat', request.source + ' → ' + request.target),
        make('p', 'pr-muted', this.platform.data.protected ? 'main / dev 已开启分支保护' : '当前未开启直接推送保护')
      );

      aside.append(authorBlock, assigneeBlock, reviewerBlock);
      if (historyBlock) aside.append(historyBlock);
      aside.append(diffBlock, branchBlock);
      return aside;
    }

    renderCommits(container, view) {
      const card = make('section', 'pr-card');
      card.append(make('h4', '', '包含的提交（' + view.commits.length + '）'));
      if (!view.commits.length) card.append(make('p', 'pr-muted', '没有可查看的提交。'));
      const list = make('div', 'pr-commit-list');
      // 视图层按新到旧倒序展示，保持平台层 inspect().commits 正序以兼容 rebase 重放。
      for (const commit of [...view.commits].reverse()) {
        const row = make('div', 'pr-commit-row pr-commit');
        row.append(make('code', 'pr-ref', commit.id), make('span', 'pr-commit-msg', commit.message), make('code', 'pr-muted', commit.hash));
        list.append(row);
      }
      card.append(list);
      container.append(card);
    }

    renderOverview(container, request, actor, view) {
      const owner = actor === request.author || actor === 'integrator';
      const descCard = make('section', 'pr-card pr-desc-card');
      descCard.append(make('h4', '', '合并请求说明'), make('p', 'pr-description', request.body || '未填写说明。'));
      if (request.status === 'open' && owner) {
        const edit = make('details', 'pr-edit');
        edit.append(make('summary', '', '编辑标题与说明'));
        const editTitle = input('input', 'pr-edit-title', 160), editBody = input('textarea', 'pr-edit-body', 4000);
        editTitle.value = this.drafts['edit-title'] ?? request.title; editBody.value = this.drafts['edit-body'] ?? request.body;
        editTitle.addEventListener('input', () => { this.drafts['edit-title'] = editTitle.value; });
        editBody.addEventListener('input', () => { this.drafts['edit-body'] = editBody.value; });
        edit.append(label('标题', editTitle), label('说明', editBody), button('保存说明', () => {
          const result = this.act('edit', { title: editTitle.value, body: editBody.value }, '更新 PR 说明');
          if (result.ok) { delete this.drafts['edit-title']; delete this.drafts['edit-body']; this.update(); }
        }));
        descCard.append(edit);
      }
      container.append(descCard);

      this.renderMergeWidget(container, request, actor, view);
      this.renderDiscussion(container, request, view);
      this.renderTimeline(container, request);
    }

    renderMergeWidget(container, request, actor, view) {
      const section = make('section', 'pr-card pr-merge-widget');
      const owner = actor === request.author || actor === 'integrator';
      if (request.status === 'merged') {
        section.append(
          make('h4', '', '合并状态'),
          make('p', 'pr-success', '已通过 ' + strategyLabel(request.merged.strategy) + ' 合并至 ' + request.target + '（' + request.merged.id + '）。请回到各身份执行 fetch 并同步本地分支。')
        );
        if (owner && !['main', 'dev'].includes(request.source) && Object.hasOwn(this.platform.sim.state.remote.branches, request.source)) {
          section.append(button('删除远程来源分支', () => this.act('delete-source', {}, '清理远程分支')));
        }
        container.append(section);
        return;
      }
      if (request.status === 'closed') {
        section.append(make('h4', '', '合并状态'), make('p', 'pr-muted', this.closedState(request).message));
        container.append(section);
        return;
      }

      const managing = actor === 'integrator';
      const defaultStrategy = this.drafts.strategy || (request.squash ? 'squash' : 'merge');
      const status = this.platform.eligibility(request, actor, managing ? defaultStrategy : undefined, view);
      const latest = this.latestReviews(request);
      const hasChangesRequested = [...latest.values()].some(review => review.decision === 'changes');
      const unresolved = request.comments.filter(item => item.thread && !item.resolved).length;
      const pipe = pipelineSummary(request.checks);
      const behind = Boolean(request.base && request.head && !this.platform.repository().isAncestor(request.base, request.head));

      section.append(make('h4', '', '合并检查清单'));
      const widgetList = make('div', 'pr-widget-rows');
      const addRow = (state, heading, detail, actions = []) => {
        const row = make('div', 'pr-widget-row is-' + state);
        const icon = make('span', 'pr-widget-icon', state === 'success' ? '✓' : state === 'failure' ? '✕' : state === 'pending' ? '●' : '○');
        const copy = make('div', 'pr-widget-copy');
        copy.append(make('strong', '', heading), make('span', 'pr-muted', detail));
        row.append(icon, copy);
        if (actions.length) {
          const group = make('div', 'pr-widget-actions');
          group.append(...actions);
          row.append(group);
        }
        widgetList.append(row);
      };

      // 1. 流水线 / 检查
      addRow(pipe.state, '流水线检查', pipe.text, [button('查看流水线', () => this.selectTab('checks'))]);

      // 2. 代码审批（GitLab 风格：缺失分支或无待合入提交时隐藏正式批准入口；概览快捷批准绑定当前查看版本）
      const missingRefs = [
        !request.head ? '来源分支 ' + request.source : '',
        !request.base ? '目标分支 ' + request.target : ''
      ].filter(Boolean);
      const hasComparableRefs = Boolean(request.head && request.base && view.mergeBase);
      const hasPendingCommits = hasComparableRefs && view.commits.length > 0;
      const renderedVersion = { head: request.head, base: request.base, mergeBase: view.mergeBase };
      const approvalState = !hasComparableRefs
        ? 'failure'
        : !hasPendingCommits
          ? 'pending'
          : request.draft
            ? 'pending'
            : hasChangesRequested
              ? 'failure'
              : status.approvals.length
                ? 'success'
                : 'idle';
      const approvalDetail = !hasComparableRefs
        ? '远程' + (missingRefs.join('与') || '分支快照') + '不可用，无法批准空版本；请先恢复分支后再审核（有效批准 0 / 1）'
        : !hasPendingCommits
          ? '来源当前没有尚未合入目标的提交，暂不能批准（历史讨论已保留）'
          : request.draft
            ? '草稿状态，准备好审核后方可批准'
            : hasChangesRequested
              ? '有审核人要求修改，须由原审核人重新批准（有效批准 ' + status.approvals.length + ' / 1）'
              : status.approvals.length
                ? '有效批准 ' + status.approvals.length + ' / 1（' + status.approvals.map(item => actorName(item.actor)).join('、') + '）'
                : '需要至少一位其他身份批准最新改动（0 / 1）';
      const alreadyApproved = status.approvals.some(item => item.actor === actor);
      const reviewActions = [];
      if (actor !== request.author) {
        if (!request.draft && hasPendingCommits) {
          const quickApprove = button(
            alreadyApproved ? '已批准' : '批准',
            () => this.act('review', { decision: 'approve', body: '', version: renderedVersion }, '批准改动'),
            alreadyApproved ? 'button quiet small' : 'button primary small'
          );
          quickApprove.id = 'pr-quick-approve';
          quickApprove.disabled = alreadyApproved;
          if (alreadyApproved) quickApprove.title = '当前身份已批准最新改动，无需重复批准；若来源有新推送使批准失效，按钮会重新启用';
          reviewActions.push(quickApprove);
        }
        if (hasComparableRefs) {
          const goReview = button(alreadyApproved ? '查看文件变化' : '去文件变化审核', () => {
            this.drafts['review-open'] = !alreadyApproved;
            this.selectTab('files');
          });
          goReview.id = 'pr-go-review';
          reviewActions.push(goReview);
        }
      }
      addRow(approvalState, '代码审批', approvalDetail, reviewActions);

      // 3. 讨论解决
      addRow(unresolved ? 'failure' : 'success', '审核讨论', unresolved ? '还有 ' + unresolved + ' 个待解决讨论' : '所有审核讨论均已解决');

      // 4. 分支同步与冲突
      const branchState = !hasComparableRefs || view.conflict || behind || !view.commits.length ? 'failure' : 'success';
      const branchDetail = !hasComparableRefs
        ? '远程' + (missingRefs.join('与') || '分支') + '已删除，请回到本地仓库重新推送以恢复分支'
        : view.conflict
          ? view.conflict
          : behind
            ? '来源分支落后于 ' + request.target + '，需同步最新目标分支并推送'
            : !view.commits.length
              ? '来源当前没有尚未合入目标的提交（可能已回退）；历史讨论已保留，继续推送新提交后可恢复评审'
              : '已包含最新 ' + request.target + ' 提交，无合并冲突';
      addRow(branchState, '分支同步与冲突', branchDetail);
      section.append(widgetList);

      const reasons = make('ul', 'pr-gates'); reasons.id = 'pr-gates';
      for (const reason of status.reasons) reasons.append(make('li', '', reason));
      if (status.reasons.length) section.append(reasons);
      else {
        section.append(make('p', 'pr-success', managing ? '✓ 全部合并条件已满足，可以执行合并。' : '✓ 全部合并条件已满足，等待合并负责人执行合并。'));
      }

      if (managing) {
        const mergeBar = make('div', 'pr-merge-controls');
        const strategy = input('select', 'pr-merge-strategy');
        options(strategy, [['merge', '创建合并提交（--no-ff）'], ['squash', '压缩为一个提交（Squash）'], ['rebase', '变基合并（重写普通提交）']], defaultStrategy);
        strategy.addEventListener('change', () => { this.drafts.strategy = strategy.value; this.update(); });

        const protectedSource = ['main', 'dev'].includes(request.source);
        const delBox = input('input', 'pr-merge-delete-source'); delBox.type = 'checkbox';
        delBox.disabled = protectedSource;
        delBox.checked = protectedSource ? false : Boolean(this.drafts.deleteSource ?? request.deleteSource);
        delBox.addEventListener('change', () => { this.drafts.deleteSource = delBox.checked; });

        const merge = button('合并 PR', () => this.act('merge', { strategy: strategy.value, deleteSource: delBox.checked }, '合并 PR'), 'button primary');
        merge.id = 'pr-merge'; merge.disabled = !status.canMerge;
        mergeBar.append(label('合并方式', strategy), label('合并后删除来源分支', delBox), merge);
        section.append(mergeBar);
      }

      if (actor === request.author) {
        const guide = make('details', 'pr-sync-guide');
        if (view.conflict || behind) guide.open = true;
        guide.append(make('summary', '', '需要同步功能分支或处理冲突？'));
        guide.append(make('p', 'pr-muted', '回到作者仓库，在功能分支同步目标。已发布的分支建议 merge；解决冲突后 add、commit 再 push。下列按钮只填命令。'));
        for (const command of ['git fetch origin', 'git switch ' + root.GitCommandAssist.quote(request.source), 'git merge ' + root.GitCommandAssist.quote('origin/' + request.target), 'git push']) {
          guide.append(button(command, () => { this.dialog.close(); this.onCommand(command, request.author); }));
        }
        section.append(guide);
      }
      container.append(section);
    }

    renderDiscussion(container, request, view) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '评审意见与讨论'));
      const mutable = request.status === 'open', latest = this.latestReviews(request);
      const latestSet = new Set(latest.values());
      for (const review of latest.values()) {
        const stale = review.dismissed || !request.head || !view.mergeBase || review.head !== request.head || review.mergeBase !== view.mergeBase;
        const caption = review.decision === 'changes' ? '要求修改' : stale ? '批准已失效，需重新审核' : '已批准';
        section.append(make('p', 'pr-review-state', actorName(review.actor) + ' · ' + caption + ' · ' + (review.head || '已删除') + (review.body ? '：' + review.body : '')));
      }
      if (!latest.size) section.append(make('p', 'pr-muted', '尚无正式审核结论。'));
      // 同一审核人有多轮正式审核时，将早期轮次作为历史记录单独展示，既不丢正文又与当前结论区分。
      const earlierReviews = request.reviews.filter(item => item.decision !== 'comment' && !latestSet.has(item));
      if (earlierReviews.length) {
        const historyBox = make('div', 'pr-review-history');
        historyBox.append(make('p', 'pr-muted pr-review-history-title', '历史审核记录'));
        for (const review of earlierReviews) {
          const actionText = review.decision === 'changes' ? '要求修改' : '批准改动';
          historyBox.append(make('p', 'pr-review-state is-history', actorName(review.actor) + ' · 历史审核（' + actionText + '） · ' + (review.head || '已删除') + (review.body ? '：' + review.body : '')));
        }
        section.append(historyBox);
      }
      for (const review of request.reviews.filter(item => item.decision === 'comment')) {
        section.append(make('p', 'pr-description pr-review-comment', actorName(review.actor) + ' · 审核评论 · ' + review.head + '：' + review.body));
      }
      for (const note of request.comments.filter(item => !item.thread)) {
        section.append(make('p', 'pr-description pr-note-comment', actorName(note.actor) + ' · 评论 · ' + note.head + '：' + note.body));
      }
      for (const comment of request.comments.filter(item => item.thread)) section.append(this.renderThread(comment, request, view));
      if (mutable) {
        const comment = this.fieldDraft('comment-body', '发表普通评论');
        section.append(comment.group, button('发表评论', () => {
          const result = this.act('comment', { body: comment.field.value, thread: false }, '发表评论');
          if (result.ok) {
            delete this.drafts['comment-body'];
            this.update();
          }
        }));
      }
      container.append(section);
    }

    renderThread(comment, request, view) {
      const thread = make('div', 'pr-thread' + (comment.resolved ? ' is-resolved' : ''));
      const line = comment.side ? ' · ' + lineName(comment.side, comment.line) : comment.line ? ' · 第 ' + comment.line + ' 行' : '';
      const old = comment.head !== request.head || (comment.mergeBase && comment.mergeBase !== view.mergeBase);
      thread.append(make('strong', '', '#' + comment.id + ' ' + actorName(comment.actor) + ' · ' + (comment.path || '整体讨论') + line +
        (old ? ' · 旧版本 ' + comment.head : '') + (comment.resolved ? ' · 已解决' : ' · 待解决')), make('p', '', comment.body));
      for (const reply of comment.replies || []) thread.append(make('p', '', actorName(reply.actor) + '：' + reply.body));
      if (request.status === 'open') {
        const reply = this.fieldDraft('reply-' + comment.id, '回复讨论');
        thread.append(reply.group, button('回复 #' + comment.id, () => {
          const result = this.act('reply', { comment: comment.id, body: reply.field.value }, '回复讨论');
          if (result.ok) { delete this.drafts['reply-' + comment.id]; this.update(); }
        }), button(comment.resolved ? '重新打开讨论' : '解决讨论', () => this.act('resolve', { comment: comment.id, resolved: !comment.resolved }, '更新讨论状态')));
      }
      return thread;
    }

    renderChecks(container, request, actor) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '流水线状态（Pipeline / 模拟 CI）'));
      const check = request.checks;
      if (check) {
        section.append(
          make('p', 'pr-muted', '流水线 #' + check.token + ' · 绑定版本 ' + check.head + ' + ' + check.base + ' · 两项检查独立运行，均须通过才满足合并门禁（模拟业务测试通过不会覆盖预合并失败）。')
        );
        const stages = make('div', 'pr-pipeline-stages');
        const makeStage = (name, state, detail) => {
          const card = make('div', 'pr-stage-card is-' + state);
          const head = make('div', 'pr-stage-head');
          head.append(make('strong', '', name), make('span', 'pr-check-badge ' + state, checkName(state)));
          card.append(head);
          if (detail) card.append(make('p', '', detail));
          return card;
        };
        stages.append(
          makeStage('自动检查 · 预合并与冲突标记', check.structure, check.detail || '虚拟合并无冲突、无残留标记'),
          makeStage('手动模拟 · 模拟业务测试', check.business, check.report || (check.business === 'pending' ? '等待合并负责人录入模拟测试结果' : ''))
        );
        section.append(stages);
      } else {
        section.append(make('p', 'pr-check-state', '当前版本尚无流水线记录；来源或目标更新后需要重新运行。'));
      }
      container.append(section);
      if (request.status !== 'open' || actor !== 'integrator') return;
      const controls = make('section', 'pr-card');
      controls.append(make('h4', '', '实验室 · 模拟 CI 控制台'), make('p', 'pr-muted', '离线环境不执行真实构建；由合并负责人触发检查并录入模拟业务测试结果。'));
      const run = button('运行模拟检查', () => this.act('checks', {}, '运行模拟检查'), 'button primary small'); run.id = 'pr-run-checks'; run.disabled = request.draft;
      controls.append(run);
      if (check?.business === 'pending') {
        const reportKey = 'check-report-' + check.token;
        const report = this.fieldDraft('check-report', '模拟测试记录（必填，例如验证场景及预期结果）', 2000, reportKey);
        controls.append(report.group);
        for (const [outcome, caption] of [['success', '模拟测试通过'], ['failure', '模拟测试失败']]) {
          const complete = button(caption, () => {
            const result = this.act('check-result', { token: check.token, outcome, report: report.field.value }, caption);
            if (result.ok) { delete this.drafts[reportKey]; this.update(); }
          }, outcome === 'success' ? 'button primary small' : 'button quiet small');
          complete.id = 'pr-check-' + outcome; controls.append(complete);
        }
      }
      container.append(controls);
    }

    renderFiles(request, actor, view) {
      if (!request.head || !request.base || !view.mergeBase) {
        const missing = [!request.head ? '来源分支 ' + request.source : '', !request.base ? '目标分支 ' + request.target : ''].filter(Boolean);
        const card = make('section', 'pr-card pr-missing-notice');
        card.id = 'pr-missing-branch-notice';
        card.append(
          make('h4', '', '当前无法对比文件变化'),
          make('p', 'pr-muted', '远程' + (missing.join('与') || '分支快照') + '已删除，正式审核与批准入口已暂停；原有历史讨论保留在概览页。请回到本地仓库重新执行 git push -u origin ' + (!request.head ? request.source : request.target) + ' 恢复分支。')
        );
        this.detailPage.append(card);
        return;
      }
      const mutable = request.status === 'open';
      const toolbar = make('div', 'pr-files-toolbar');
      const summary = make('div', 'pr-files-summary');
      summary.append(make('strong', '', '共 ' + view.files.length + ' 个文件变化'), statNode(view.added, view.removed));
      toolbar.append(summary);
      let reviewForm = null;
      if (mutable && actor !== request.author) {
        const panel = this.buildReviewPanel(request, view);
        toolbar.append(panel.toggle);
        reviewForm = panel.form;
      }
      this.detailPage.append(toolbar);
      if (reviewForm) this.detailPage.append(reviewForm);

      if (!view.commits.length) {
        const emptyCard = make('section', 'pr-card');
        emptyCard.id = 'pr-empty-diff-notice';
        emptyCard.append(
          make('h4', '', '当前无可合入的文件变化'),
          make('p', 'pr-muted', '来源分支当前没有相对目标的新增提交（可能已被回退），暂不能批准；历史讨论保留在概览页，继续向来源分支推送新提交后可恢复评审。')
        );
        this.detailPage.append(emptyCard);
        return;
      }

      const diff = make('div', 'pr-diff');
      diff.id = 'pr-diff';
      const remote = this.platform.sim.state.remote;
      const anchors = new Map();
      const keyFor = ({ path, side, line }) => JSON.stringify([path, side || null, line]);
      for (const comment of request.comments) {
        if (!comment.thread || !comment.path || comment.head !== request.head) continue;
        if (comment.line && (!comment.side || comment.mergeBase !== view.mergeBase)) continue;
        const key = keyFor(comment);
        if (!anchors.has(key)) anchors.set(key, []);
        anchors.get(key).push(comment);
      }
      const discussionAt = (path, side, line) => {
        const key = keyFor({ path, side, line });
        const draftKey = JSON.stringify([request.head, view.mergeBase, key]);
        const panel = make('div', 'pr-inline-slot');
        for (const comment of anchors.get(key) || []) panel.append(this.renderThread(comment, request, view));
        return {
          panel,
          add: mutable ? this.inlineComposer(panel, { path, side, line }, draftKey) : null
        };
      };
      root.GitGraphViewer.renderCommit(diff, remote.commits[request.head], { commits: remote.commits, remote }, {
        compareBase: view.mergeBase,
        decorateFile: (path, section) => {
          const { add, panel } = discussionAt(path, null, null);
          const title = make('div', 'pr-file-header');
          title.append(section.firstElementChild);
          if (add) title.append(add);
          section.append(title, panel);
        },
        decorateLine: (path, line, row) => {
          const side = line.kind === 'removed' ? 'old' : 'new';
          const number = side === 'old' ? line.oldLine : line.newLine;
          const { add, panel } = discussionAt(path, side, number);
          if (add) {
            add.classList.add('pr-line-add');
            row.children[2].append(add);
          }
          if (!add && !panel.childElementCount) return;
          const commentRow = make('tr', 'pr-inline-row');
          const cell = make('td');
          cell.colSpan = 4;
          cell.append(panel);
          commentRow.append(cell);
          row.parentNode.append(commentRow);
        }
      });
      this.detailPage.append(diff);
    }

    /** 审核面板严格绑定打开/编辑时的来源与比较基线，防止旧版本草稿直接批准新提交；为 M2 批量审核预留版本字段。 */
    buildReviewPanel(request, view) {
      const currentVersion = { head: request.head, base: request.base, mergeBase: view.mergeBase };
      const savedVersion = this.drafts['review-version'];
      const hasDraft = Boolean((this.drafts['review-body'] || '').trim() || (this.drafts['review-decision'] && this.drafts['review-decision'] !== 'comment'));
      const staleDraft = Boolean(
        savedVersion &&
        hasDraft &&
        (savedVersion.head !== currentVersion.head || savedVersion.base !== currentVersion.base || savedVersion.mergeBase !== currentVersion.mergeBase)
      );
      if (staleDraft && this.drafts['review-decision'] && this.drafts['review-decision'] !== 'comment') {
        this.drafts['review-decision'] = 'comment';
      }

      const form = make('form', 'pr-review-form');
      form.id = 'pr-review-form';
      let staleNotice = null;
      if (staleDraft) {
        const fmt = id => id || '已删除';
        const changes = [];
        if (savedVersion.head !== currentVersion.head) {
          changes.push('来源提交由 ' + fmt(savedVersion.head) + ' 更新至 ' + fmt(currentVersion.head));
        }
        if (savedVersion.base !== currentVersion.base) {
          changes.push('目标分支由 ' + fmt(savedVersion.base) + ' 更新至 ' + fmt(currentVersion.base));
        }
        if (savedVersion.mergeBase !== currentVersion.mergeBase) {
          changes.push('比较基线（共同祖先）由 ' + fmt(savedVersion.mergeBase) + ' 变为 ' + fmt(currentVersion.mergeBase));
        }
        staleNotice = make(
          'p',
          'pr-review-stale',
          '原审核草稿对应版本已过期（' + changes.join('；') + '）。已保留旧意见供参考并清除原批准/修改结论，请核对新改动后重新选择结论。'
        );
        staleNotice.id = 'pr-review-stale';
        form.append(staleNotice);
      }

      const bindCurrentVersion = () => {
        this.drafts['review-version'] = { ...currentVersion };
        if (staleNotice) {
          staleNotice.remove();
          staleNotice = null;
        }
      };

      const review = this.fieldDraft('review-body', '整体审核意见');
      review.field.addEventListener('input', bindCurrentVersion);
      const side = make('div', 'pr-review-side');
      const optionsBox = make('fieldset', 'pr-review-options');
      optionsBox.append(make('legend', '', '审核结论'));
      const canApprove = !request.draft && Boolean(request.head && request.base && view.mergeBase && view.commits.length);
      const decisions = request.draft
        ? [['comment', '仅评论']]
        : canApprove
          ? [['comment', '仅评论'], ['approve', '批准改动'], ['changes', '要求修改']]
          : [['comment', '仅评论'], ['changes', '要求修改']];
      const selected = decisions.some(([decision]) => decision === this.drafts['review-decision'])
        ? this.drafts['review-decision'] : 'comment';
      for (const [decision, caption] of decisions) {
        const choice = input('input', 'pr-review-' + decision);
        choice.type = 'radio'; choice.name = 'decision'; choice.value = decision; choice.checked = decision === selected;
        choice.addEventListener('change', () => {
          this.drafts['review-decision'] = choice.value;
          bindCurrentVersion();
        });
        const option = make('label', 'pr-review-choice');
        option.append(choice, make('span', '', caption));
        optionsBox.append(option);
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        const decision = form.elements.decision.value;
        // 若仍带有过期版本标记且未重新确认，强制以原绑定版本送交平台拦截，避免旧稿误批新版。
        const submittedVersion = staleNotice ? savedVersion : (this.drafts['review-version'] || currentVersion);
        const result = this.act('review', { decision, body: review.field.value, version: submittedVersion }, decisions.find(([key]) => key === decision)[1]);
        if (result.ok) {
          for (const key of ['review-body', 'review-decision', 'review-open', 'review-version']) delete this.drafts[key];
          this.selectTab('conversation');
        }
      });
      const submit = make('button', 'button primary small', '提交审核');
      submit.type = 'submit';
      const toggle = button('审核改动', () => {
        form.hidden = !form.hidden;
        this.drafts['review-open'] = !form.hidden;
        if (!form.hidden && !staleDraft) this.drafts['review-version'] = { ...currentVersion };
        toggle.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) review.field.focus();
      }, 'button primary small');
      toggle.id = 'pr-start-review';
      form.hidden = !this.drafts['review-open'];
      if (!form.hidden && !savedVersion) this.drafts['review-version'] = { ...currentVersion };
      toggle.setAttribute('aria-expanded', String(!form.hidden));
      toggle.setAttribute('aria-controls', form.id);
      side.append(optionsBox, submit);
      form.append(review.group, side);
      return { toggle, form };
    }

    /** 差异讨论在原位置录入。草稿只在对应身份、PR 和差异版本下恢复。 */
    inlineComposer(panel, location, draftKey) {
      const caption = location.line ? lineName(location.side, location.line) : '文件';
      const actionLabel = '评论 ' + location.path + ' · ' + caption;
      const add = button(location.line ? '+' : '评论文件', () => {
        this.detailPage.querySelector('.pr-inline-form')?.remove();
        this.drafts['inline-open'] = draftKey;
        showForm().focus();
      });
      add.setAttribute('aria-label', actionLabel);
      const showForm = () => {
        const form = make('div', 'pr-inline-form');
        const comment = this.fieldDraft('inline-comment', actionLabel, 2000, draftKey);
        form.append(comment.group, button('提交讨论', () => {
          const result = this.act('comment', { ...location, body: comment.field.value, thread: true }, '新增审核讨论');
          if (result.ok) {
            delete this.drafts[draftKey];
            delete this.drafts['inline-open'];
            this.update();
            [...this.detailPage.querySelectorAll('button[aria-label]')].find(item => item.getAttribute('aria-label') === actionLabel)?.focus({ preventScroll: true });
          }
        }), button('取消', () => {
          delete this.drafts['inline-open'];
          form.remove();
          add.focus();
        }));
        panel.append(form);
        return comment.field;
      };
      if (this.drafts['inline-open'] === draftKey) showForm();
      return add;
    }

    /** 活动记录仅呈现系统与状态变更摘要，过滤已在上方讨论区完整展示的普通评论与回复，避免全文双写。 */
    renderTimeline(container, request) {
      const section = make('section', 'pr-timeline');
      section.append(make('h4', '', '活动记录'));
      const events = request.timeline.filter(event => !['comment', 'reply'].includes(event.kind));
      for (const event of events) {
        section.append(make('p', '', new Date(event.timestamp).toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + actorName(event.actor) + '：' + event.message));
      }
      container.append(section);
    }
  }

  root.GitPullRequestView = { View };
})(globalThis);
