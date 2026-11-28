/* 平台界面只通过统一操作入口写状态，用户文本只进入文本节点。 */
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
  const stateName = request => request.status === 'merged' ? '已合并' : request.status === 'closed' ? '已关闭' : request.draft ? '草稿' : '等待审核';
  const checkName = value => ({ success: '通过', failure: '失败', pending: '等待结果' })[value] || value;

  class View {
    constructor({ platform, readActor, readBranch, switchActor, onAction, beforeOpen, onCommand, onUndo, canUndo, readUndo }) {
      Object.assign(this, { platform, readActor, readBranch, switchActor, onAction, beforeOpen, onCommand, onUndo, canUndo, readUndo });
      this.selected = null; this.tab = 'conversation'; this.creating = false; this.draftBuckets = {}; this.composeBuckets = {};
      this.trigger = button('PR 审核', () => this.open(), 'button quiet');
      this.trigger.id = 'pr-open'; this.trigger.setAttribute('aria-controls', 'pr-dialog'); this.trigger.setAttribute('aria-haspopup', 'dialog');
      document.getElementById('help-button').before(this.trigger);
      this.dialog = make('dialog', 'pr-dialog'); this.dialog.id = 'pr-dialog';
      this.dialog.setAttribute('aria-labelledby', 'pr-title');
      const header = make('header', 'pr-header');
      const title = make('h2', '', 'Pull Requests · 协作审核'); title.id = 'pr-title';
      this.identity = input('select', 'pr-actor');
      options(this.identity, Object.entries(names).map(([key, role]) => [key, role.button]), readActor());
      this.identity.setAttribute('aria-label', 'PR 操作身份');
      this.identity.addEventListener('change', () => { switchActor(this.identity.value); this.update(); });
      this.undo = button('撤销上一步', () => onUndo());
      this.undo.id = 'pr-undo';
      this.undoPreview = make('p', 'pr-undo-preview'); this.undoPreview.id = 'pr-undo-preview';
      this.undo.setAttribute('aria-describedby', this.undoPreview.id);
      this.closeButton = button('关闭', () => this.dialog.close());
      header.append(title, label('当前身份', this.identity), this.undo, this.closeButton);
      this.feedback = make('p', 'pr-feedback'); this.feedback.id = 'pr-feedback'; this.feedback.setAttribute('role', 'status');
      this.protection = input('input', 'pr-protection'); this.protection.type = 'checkbox';
      this.protection.addEventListener('change', () => this.act('protection', { enabled: this.protection.checked }, '设置分支保护'));
      this.protectionNote = make('span');
      const settings = make('div', 'pr-settings');
      settings.append(label('保护 main / dev：禁止直接推送，必须通过 PR', this.protection), this.protectionNote);
      const guide = make('p', 'pr-guide', '推送功能分支 → 创建 PR → 查看差异和讨论 → 其他身份审核 → 模拟检查 → 负责人合并。平台合并只更新远程，各本地仓库仍须 fetch / pull。');
      const layout = make('div', 'pr-layout'), sidebar = make('aside', 'pr-sidebar');
      this.filter = input('select', 'pr-filter');
      options(this.filter, [['open', '开放 PR'], ['merged', '已合并'], ['closed', '已关闭'], ['all', '全部 PR']], 'open');
      this.filter.setAttribute('aria-label', '筛选 PR');
      this.filter.addEventListener('change', () => this.update());
      this.list = make('div', 'pr-list'); this.list.id = 'pr-list';
      const create = button('＋ 创建 PR', () => { this.creating = true; this.update(); this.title.focus(); }, 'button primary small');
      create.id = 'pr-new';
      sidebar.append(create, this.filter, this.list);
      this.main = make('main', 'pr-main');
      this.form = make('form', 'pr-compose'); this.form.id = 'pr-create-form';
      this.title = input('input', 'pr-create-title', 160);
      this.title.required = true; this.title.placeholder = '简要说明这次修改的目的';
      this.body = input('textarea', 'pr-create-body', 4000);
      this.body.placeholder = '修改内容、验证方式与结果、需要关注的风险';
      this.source = input('select', 'pr-source'); this.target = input('select', 'pr-target');
      this.draft = input('input', 'pr-create-draft'); this.draft.type = 'checkbox';
      for (const [key, field] of [['title', this.title], ['body', this.body], ['source', this.source], ['target', this.target], ['draft', this.draft]]) {
        field.addEventListener('input', () => { this.compose[key] = key === 'draft' ? field.checked : field.value; });
      }
      const route = make('div', 'pr-form-row');
      route.append(label('来源（已推送分支）', this.source), make('span', '', '→'), label('目标分支', this.target));
      this.form.append(make('h3', '', '创建 Pull Request'), route, label('标题', this.title), label('说明与验证记录', this.body),
        label('先创建为草稿', this.draft), make('p', 'pr-muted', '只比较共享远程的提交；编辑草稿、暂存区和未推送提交不会进入 PR。'));
      const submit = make('button', 'button primary', '创建 PR'); submit.type = 'submit';
      this.form.append(submit, button('取消', () => { this.creating = false; this.update(); }));
      this.form.addEventListener('submit', event => {
        event.preventDefault();
        const result = this.act('create', { title: this.title.value, body: this.body.value, source: this.source.value, target: this.target.value, draft: this.draft.checked }, '创建 PR');
        if (result.ok) {
          this.selected = result.requestId; this.creating = false; this.compose = {}; this.tab = 'conversation';
          this.filter.value = 'open'; this.update();
        }
      });
      this.detail = make('section', 'pr-detail'); this.detail.id = 'pr-detail';
      this.main.append(this.form, this.detail); layout.append(sidebar, this.main);
      this.dialog.append(header, this.undoPreview, settings, guide, this.feedback, layout);
      this.dialog.addEventListener('close', () => this.trigger.focus({ preventScroll: true }));
      this.dialog.addEventListener('click', event => {
        if (event.target !== this.dialog) return;
        const box = this.dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) this.dialog.close();
      });
      document.body.append(this.dialog);
    }

    open() {
      if (this.dialog.open) return;
      this.beforeOpen(); this.feedback.textContent = '';
      this.dialog.showModal(); this.update();
    }

    /** 审核草稿按身份和 PR 隔离，创建表单按身份隔离，避免切换后代入他人的未发送意见。 */
    get drafts() { return this.draftBuckets[this.readActor() + ':' + this.selected] ||= {}; }
    get compose() { return this.composeBuckets[this.readActor()] ||= {}; }
    set compose(value) { this.composeBuckets[this.readActor()] = value; }

    /** 深复制嵌套草稿，防止后续输入污染撤销快照；平台数据已在模拟器状态中。 */
    capture() {
      return { selected: this.selected, tab: this.tab, creating: this.creating,
        draftBuckets: structuredClone(this.draftBuckets), composeBuckets: structuredClone(this.composeBuckets),
        filter: this.filter.value, open: this.dialog.open };
    }

    restore(snapshot) {
      if (!snapshot) return this.reset();
      Object.assign(this, { selected: snapshot.selected, tab: snapshot.tab, creating: snapshot.creating,
        draftBuckets: structuredClone(snapshot.draftBuckets), composeBuckets: structuredClone(snapshot.composeBuckets) });
      this.filter.value = snapshot.filter;
      this.feedback.textContent = '';
      if (snapshot.open && !this.dialog.open) this.dialog.showModal();
      if (!snapshot.open && this.dialog.open) this.dialog.close();
    }

    reset() {
      this.selected = null; this.tab = 'conversation'; this.creating = false; this.draftBuckets = {}; this.composeBuckets = {}; this.filter.value = 'open';
      this.feedback.textContent = '';
      if (this.dialog.open) this.dialog.close();
    }

    act(action, payload, caption) {
      const scoped = !['protection', 'create'].includes(action);
      const request = scoped && this.platform.data.requests.find(item => item.id === this.selected);
      const version = request ? { head: request.head, base: request.base } : null;
      const result = this.onAction(action, scoped ? { id: this.selected, ...payload, version } : payload, caption);
      this.feedback.textContent = result.output;
      this.feedback.classList.toggle('error', !result.ok);
      return result;
    }

    /** 撤销回到模态窗口时保留可操作焦点；关闭窗口的撤销由主终端接管反馈。 */
    announceUndo(message) {
      if (!this.dialog.open) return false;
      this.feedback.textContent = message; this.feedback.classList.remove('error');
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
      const count = data.requests.filter(request => request.status === 'open').length;
      this.trigger.textContent = 'PR 审核' + (count ? '（' + count + '）' : '') + (data.protected ? ' · 已保护' : '');
      this.identity.value = actor; this.protection.checked = data.protected; this.protection.disabled = actor !== 'integrator';
      this.protectionNote.textContent = actor !== 'integrator' ? '切换合并负责人配置保护。' : 'PR 合并始终要求审核、讨论解决、版本同步及检查通过。';
      this.undo.disabled = !this.canUndo();
      this.undo.title = this.readUndo();
      this.undoPreview.textContent = this.undo.title;
      if (!this.dialog.open) return;
      const requests = data.requests.filter(request => this.filter.value === 'all' || request.status === this.filter.value).slice().reverse();
      this.list.replaceChildren(...requests.map(request => {
        const row = button('#' + request.id + ' ' + request.title + ' · ' + stateName(request), () => {
          this.selected = request.id; this.creating = false; this.tab = 'conversation'; this.update();
        }, 'pr-list-item');
        row.setAttribute('aria-current', String(request.id === this.selected)); return row;
      }));
      if (!requests.length) this.list.append(make('p', 'pr-muted', '暂无此类 PR'));
      const branches = Object.keys(this.platform.sim.state.remote.branches).sort().map(name => [name, name]);
      const current = this.readBranch();
      options(this.source, branches, this.compose.source || (current !== 'main' && current !== 'dev' ? current : branches.find(([name]) => !['main', 'dev'].includes(name))?.[0]));
      options(this.target, branches, this.compose.target || (this.source.value === 'dev' ? 'main' : 'dev'));
      this.title.value = this.compose.title || ''; this.body.value = this.compose.body || ''; this.draft.checked = Boolean(this.compose.draft);
      this.form.hidden = !this.creating;
      this.detail.hidden = this.creating;
      if (this.creating) return;
      const request = data.requests.find(item => item.id === this.selected);
      this.detail.replaceChildren();
      if (!request) {
        this.detail.append(make('h3', '', '从一次真实的代码评审开始'), make('p', '', '先在功能分支编辑、提交并 push，再点击“创建 PR”。准备好后，切换其他身份审核。'),
          make('p', 'pr-muted', '普通命令练习默认不保护分支。需要模拟团队流程时，由合并负责人勾选上方保护开关。'));
        return;
      }
      this.renderRequest(request, actor);
    }

    renderRequest(request, actor) {
      const view = this.platform.inspect(request);
      const title = make('h3', '', '#' + request.id + ' ' + request.title); title.id = 'pr-request-title';
      this.detail.append(title, make('p', 'pr-meta', stateName(request) + ' · ' + actorName(request.author) + ' · ' + request.source + ' → ' + request.target + ' · ' + request.head + ' / ' + request.base));
      const tabs = make('nav', 'pr-tabs');
      for (const [key, caption] of [['conversation', '讨论与审核'], ['files', '文件变化（' + view.files.length + '）'], ['commits', '提交（' + view.commits.length + '）']]) {
        const tab = button(caption, () => { this.tab = key; this.update(); }); tab.setAttribute('aria-pressed', String(this.tab === key)); tabs.append(tab);
      }
      this.detail.append(tabs);
      if (this.tab === 'files') {
        if (!view.mergeBase) { this.detail.append(make('p', '', '来源或目标已删除，无法查看当前差异。')); return; }
        const diff = make('div', 'pr-diff'); diff.id = 'pr-diff';
        const remote = this.platform.sim.state.remote, source = remote.commits[request.head];
        root.GitGraphViewer.renderCommit(diff, source, { commits: remote.commits, remote }, { compareBase: view.mergeBase });
        this.detail.append(make('p', 'pr-muted', '差异：共同祖先 ' + view.mergeBase + ' → 来源 ' + request.head + '；用于审核本功能引入的修改。'), diff);
        return;
      }
      if (this.tab === 'commits') {
        for (const commit of view.commits) this.detail.append(make('p', 'pr-commit', commit.id + ' · ' + commit.message));
        return;
      }
      this.detail.append(make('p', 'pr-description', request.body || '未填写说明。'));
      const mutable = request.status === 'open', owner = actor === request.author || actor === 'integrator';
      const actions = make('div', 'pr-actions');
      if (mutable && owner) {
        actions.append(button(request.draft ? '准备好审核' : '转为草稿', () => this.act('draft', { draft: !request.draft }, '更新草稿状态')),
          button('关闭 PR', () => this.act('close', {}, '关闭 PR')));
        const edit = make('details', 'pr-edit');
        edit.append(make('summary', '', '编辑标题与说明'));
        const editTitle = input('input', 'pr-edit-title', 160), editBody = input('textarea', 'pr-edit-body', 4000);
        editTitle.value = this.drafts['edit-title'] ?? request.title; editBody.value = this.drafts['edit-body'] ?? request.body;
        editTitle.addEventListener('input', () => { this.drafts['edit-title'] = editTitle.value; });
        editBody.addEventListener('input', () => { this.drafts['edit-body'] = editBody.value; });
        edit.append(label('PR 标题', editTitle), label('PR 说明', editBody), button('保存 PR 说明', () => {
          const result = this.act('edit', { title: editTitle.value, body: editBody.value }, '更新 PR 说明');
          if (result.ok) { delete this.drafts['edit-title']; delete this.drafts['edit-body']; this.update(); }
        }));
        this.detail.append(edit);
      }
      if (request.status === 'closed' && owner) actions.append(button('重新打开', () => this.act('reopen', {}, '重开 PR')));
      if (request.status === 'merged') {
        const strategy = { merge: '合并提交', squash: '压缩合并', rebase: '变基合并', external: '通过其他路径合入' }[request.merged.strategy];
        this.detail.append(make('p', 'pr-success', '合并结果：' + strategy + ' · ' + request.merged.id + '。请回到各身份执行 fetch，再同步本地分支。'));
        if (owner && !['main', 'dev'].includes(request.source) && Object.hasOwn(this.platform.sim.state.remote.branches, request.source)) {
          actions.append(button('删除远程来源分支', () => this.act('delete-source', {}, '清理远程分支')));
        }
      }
      this.detail.append(actions);
      this.renderReview(request, actor, view);
      this.renderChecks(request);
      if (mutable) this.renderMerge(request, actor);
      this.renderTimeline(request);
    }

    renderReview(request, actor, view) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '审核与讨论'));
      const mutable = request.status === 'open', latest = new Map();
      request.reviews.filter(review => review.decision !== 'comment').forEach(review => latest.set(review.actor, review));
      for (const review of latest.values()) {
        const stale = review.dismissed || review.head !== request.head || review.mergeBase !== view.mergeBase;
        const caption = review.decision === 'changes' ? '要求修改' : stale ? '批准已失效，需重新审核' : '已批准';
        section.append(make('p', 'pr-review-state', actorName(review.actor) + ' · ' + caption + ' · ' + review.head + (review.body ? '：' + review.body : '')));
      }
      if (!latest.size) section.append(make('p', 'pr-muted', '尚无正式审核结论。'));
      for (const review of request.reviews.filter(item => item.decision === 'comment')) {
        section.append(make('p', 'pr-description pr-review-comment', actorName(review.actor) + ' · 仅评论 · ' + review.head + '：' + review.body));
      }
      if (mutable) {
        const review = this.fieldDraft('review-body', '审核意见');
        section.append(review.group);
        const actions = make('div', 'pr-actions');
        for (const [decision, caption] of [['approve', '批准改动'], ['changes', '要求修改'], ['comment', '仅评论']]) {
          const action = button(caption, () => {
            const result = this.act('review', { decision, body: review.field.value }, caption);
            if (result.ok) { this.drafts['review-body'] = ''; this.update(); }
          });
          action.id = 'pr-review-' + decision; action.disabled = decision !== 'comment' && (actor === request.author || request.draft);
          actions.append(action);
        }
        section.append(actions, make('p', 'pr-muted', '作者不能自批。新推送使旧批准失效；“要求修改”须由原审核人重新批准。'));
      }
      for (const comment of request.comments.filter(item => item.thread)) {
        const thread = make('div', 'pr-thread');
        thread.append(make('strong', '', '#' + comment.id + ' ' + actorName(comment.actor) + ' · ' + (comment.path || '整体讨论') + (comment.line ? ':' + comment.line : '') +
          (comment.head !== request.head ? ' · 旧版本 ' + comment.head : '') + (comment.resolved ? ' · 已解决' : ' · 待解决')), make('p', '', comment.body));
        for (const reply of comment.replies || []) thread.append(make('p', '', actorName(reply.actor) + '：' + reply.body));
        if (mutable) {
          const reply = this.fieldDraft('reply-' + comment.id, '回复讨论');
          thread.append(reply.group, button('回复 #' + comment.id, () => {
            const result = this.act('reply', { comment: comment.id, body: reply.field.value }, '回复讨论');
            if (result.ok) { this.drafts['reply-' + comment.id] = ''; this.update(); }
          }), button(comment.resolved ? '重新打开讨论' : '解决讨论', () => this.act('resolve', { comment: comment.id, resolved: !comment.resolved }, '更新讨论状态')));
        }
        section.append(thread);
      }
      this.detail.append(section);
      if (!mutable) return;
      const comment = this.fieldDraft('comment-body', '新增讨论');
      const file = input('select', 'pr-comment-path'), line = input('input', 'pr-comment-line');
      options(file, [['', '整体讨论'], ...view.files.map(path => [path, path])], this.drafts['comment-path']);
      line.type = 'number'; line.min = '1'; line.value = this.drafts['comment-line'] || '';
      // 失效文件回退到整体讨论时同步清理旧位置，避免残留行号使下一次讨论无故失败。
      const syncPosition = () => {
        this.drafts['comment-path'] = file.value; line.disabled = !file.value;
        if (line.disabled) { line.value = ''; delete this.drafts['comment-line']; }
      };
      syncPosition(); file.addEventListener('change', syncPosition);
      line.addEventListener('input', () => { this.drafts['comment-line'] = line.value; });
      section.append(comment.group, label('文件位置（可选）', file), label('新 / 旧文件行号（可选）', line), button('发起需解决的讨论', () => {
        const result = this.act('comment', { body: comment.field.value, path: file.value, line: line.value, thread: true }, '新增审核讨论');
        if (result.ok) {
          for (const key of ['comment-body', 'comment-path', 'comment-line']) delete this.drafts[key];
          this.update();
        }
      }));
    }

    renderChecks(request) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '检查 · 模拟 CI 控制台'), make('p', 'pr-muted', '不会执行真实构建、单元测试或网络 CI。自动检查虚拟合并与冲突标记；模拟业务结果用于练习门禁。'));
      const check = request.checks;
      section.append(make('p', 'pr-check-state', check
        ? '检查 #' + check.token + ' · 版本 ' + check.head + ' + ' + check.base + ' ｜ 合并与标记：' + checkName(check.structure) + ' ｜ 模拟业务测试：' + checkName(check.business) + (check.detail ? ' · ' + check.detail : '') + (check.report ? ' · ' + check.report : '')
        : '尚未检查最新版本；来源或目标更新后需要重新运行。'));
      this.detail.append(section);
      if (request.status !== 'open') return;
      const run = button('运行模拟检查', () => this.act('checks', {}, '运行模拟检查')); run.id = 'pr-run-checks'; run.disabled = request.draft;
      section.append(run);
      if (check?.business === 'pending') {
        // 报告草稿绑定具体运行，其他身份重跑或版本更新后不能把旧记录带到新检查。
        const reportKey = 'check-report-' + check.token;
        const report = this.fieldDraft('check-report', '模拟测试记录（必填，例如检查场景及预期结果）', 2000, reportKey);
        section.append(report.group);
        for (const [outcome, caption] of [['success', '模拟测试通过'], ['failure', '模拟测试失败']]) {
          const complete = button(caption, () => {
            const result = this.act('check-result', { token: check.token, outcome, report: report.field.value }, caption);
            if (result.ok) { delete this.drafts[reportKey]; this.update(); }
          });
          complete.id = 'pr-check-' + outcome; section.append(complete);
        }
      }
    }

    renderMerge(request, actor) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '合并门禁'));
      const strategy = input('select', 'pr-merge-strategy');
      options(strategy, [['merge', '创建合并提交（--no-ff）'], ['squash', '压缩为一个提交'], ['rebase', '变基合并（重写普通提交）']], this.drafts.strategy || 'merge');
      strategy.addEventListener('change', () => { this.drafts.strategy = strategy.value; this.update(); });
      const status = this.platform.eligibility(request, actor, strategy.value);
      const reasons = make('ul', 'pr-gates'); reasons.id = 'pr-gates';
      for (const reason of status.reasons) reasons.append(make('li', '', reason));
      section.append(make('p', '', '有效批准：' + status.approvals.length + ' / 1'), reasons, label('合并方式', strategy));
      if (!status.reasons.length) section.append(make('p', 'pr-success', '审核、讨论、同步和模拟检查均满足条件。'));
      const merge = button('合并 PR', () => this.act('merge', { strategy: strategy.value }, '合并 PR'), 'button primary');
      merge.id = 'pr-merge'; merge.disabled = !status.canMerge; section.append(merge);
      const guide = make('details', 'pr-sync-guide'); guide.append(make('summary', '', '需要同步功能分支或处理冲突？'));
      guide.append(make('p', 'pr-muted', '回到作者仓库，在功能分支同步目标。已发布的分支建议 merge；解决冲突后 add、commit 再 push。下列按钮只填命令。'));
      for (const command of ['git fetch origin', 'git switch ' + root.GitCommandAssist.quote(request.source), 'git merge ' + root.GitCommandAssist.quote('origin/' + request.target), 'git push']) {
        guide.append(button(command, () => { this.dialog.close(); this.onCommand(command, request.author); }));
      }
      section.append(guide); this.detail.append(section);
    }

    renderTimeline(request) {
      const section = make('section', 'pr-timeline'); section.append(make('h4', '', '活动记录与审核结论'));
      for (const event of request.timeline) section.append(make('p', '', new Date(event.timestamp).toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + actorName(event.actor) + '：' + event.message));
      this.detail.append(section);
    }
  }

  root.GitPullRequestView = { View };
})(globalThis);
