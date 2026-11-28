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
  const stateName = request => request.status === 'merged' ? '已合并' : request.status === 'closed' ? '已关闭' : request.draft ? '草稿' : '开放';
  const checkName = value => ({ success: '通过', failure: '失败', pending: '等待结果' })[value] || value;
  const lineName = (side, number) => (side === 'old' ? '旧行 ' : '新行 ') + number;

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
      this.guide = guide;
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
      this.guide.hidden = !this.creating && data.requests.some(item => item.id === this.selected);
      if (this.creating) return;
      const request = data.requests.find(item => item.id === this.selected);
      this.detail.replaceChildren();
      if (!request) {
        this.detail.append(make('h3', '', '选择或创建 PR'), make('p', '', '推送功能分支后即可创建 PR。'));
        return;
      }
      this.renderRequest(request, actor);
    }

    renderRequest(request, actor) {
      const view = this.platform.inspect(request);
      const title = make('h3', '', request.title + ' #' + request.id); title.id = 'pr-request-title';
      const meta = make('p', 'pr-meta');
      meta.append(make('span', 'pr-status ' + (request.draft ? 'draft' : request.status), stateName(request)),
        make('span', '', actor === request.author ? '你发起' : actorName(request.author) + ' 发起'),
        make('code', 'pr-ref', request.source), make('span', '', '→'), make('code', 'pr-ref', request.target));
      this.detail.append(title, meta);
      const tabs = make('nav', 'pr-tabs');
      tabs.setAttribute('aria-label', 'PR 详情');
      for (const [key, caption] of [['conversation', '对话'], ['commits', '提交（' + view.commits.length + '）'], ['checks', '检查'], ['files', '文件变化（' + view.files.length + '）']]) {
        const tab = button(caption, () => this.selectTab(key));
        tab.id = 'pr-tab-' + key;
        tab.setAttribute('aria-pressed', String(this.tab === key)); tabs.append(tab);
      }
      this.detail.append(tabs);
      if (this.tab === 'files') return this.renderFiles(request, actor, view);
      if (this.tab === 'checks') return this.renderChecks(request, actor);
      if (this.tab === 'commits') {
        if (!view.commits.length) this.detail.append(make('p', 'pr-muted', '没有可查看的提交。'));
        for (const commit of view.commits) this.detail.append(make('p', 'pr-commit', commit.id + ' · ' + commit.message));
        return;
      }
      this.renderConversation(request, actor, view);
    }

    /** 切换详情分区时将焦点放回新分区入口，避免重绘后焦点落回整个弹窗。 */
    selectTab(key) {
      if (this.tab === key) return;
      this.tab = key;
      this.update();
      document.getElementById('pr-tab-' + key)?.focus({ preventScroll: true });
      this.dialog.scrollTop = 0;
    }

    renderFiles(request, actor, view) {
      if (!view.mergeBase) {
        this.detail.append(make('p', '', '当前来源或目标快照不可用。'));
        return;
      }
      const mutable = request.status === 'open';
      if (mutable && actor !== request.author) this.renderReviewForm(request);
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
      // 草稿按当前差异基线绑定，推送后不会误把旧行意见发表到新行。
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
      this.detail.append(diff);
    }

    renderReviewForm(request) {
      const panel = make('section', 'pr-review-panel');
      const form = make('form', 'pr-review-form');
      form.id = 'pr-review-form';
      const review = this.fieldDraft('review-body', '整体审核意见');
      const options = make('fieldset', 'pr-review-options');
      options.append(make('legend', '', '审核结论'));
      const decisions = request.draft ? [['comment', '仅评论']] : [['comment', '仅评论'], ['approve', '批准改动'], ['changes', '要求修改']];
      const selected = decisions.some(([decision]) => decision === this.drafts['review-decision'])
        ? this.drafts['review-decision'] : 'comment';
      for (const [decision, caption] of decisions) {
        const choice = input('input', 'pr-review-' + decision);
        choice.type = 'radio'; choice.name = 'decision'; choice.value = decision; choice.checked = decision === selected;
        choice.addEventListener('change', () => { this.drafts['review-decision'] = choice.value; });
        const option = make('label', 'pr-review-choice');
        option.append(choice, make('span', '', caption));
        options.append(option);
      }
      form.addEventListener('submit', event => {
        event.preventDefault();
        const decision = form.elements.decision.value;
        const result = this.act('review', { decision, body: review.field.value }, decisions.find(([key]) => key === decision)[1]);
        if (result.ok) {
          for (const key of ['review-body', 'review-decision', 'review-open']) delete this.drafts[key];
          this.selectTab('conversation');
        }
      });
      const submit = make('button', 'button primary small', '提交审核');
      submit.type = 'submit';
      const toggle = button('审核改动', () => {
        form.hidden = !form.hidden;
        this.drafts['review-open'] = !form.hidden;
        toggle.setAttribute('aria-expanded', String(!form.hidden));
        if (!form.hidden) review.field.focus();
      }, 'button primary small');
      toggle.id = 'pr-start-review';
      form.hidden = !this.drafts['review-open'];
      toggle.setAttribute('aria-expanded', String(!form.hidden));
      toggle.setAttribute('aria-controls', form.id);
      form.append(review.group, options, submit);
      panel.append(toggle, form);
      this.detail.append(panel);
    }

    /** 差异讨论在原位置录入。草稿只在对应身份、PR 和差异版本下恢复。 */
    inlineComposer(panel, location, draftKey) {
      const caption = location.line ? lineName(location.side, location.line) : '文件';
      const actionLabel = '评论 ' + location.path + ' · ' + caption;
      const add = button(location.line ? '+' : '评论文件', () => {
        this.detail.querySelector('.pr-inline-form')?.remove();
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
            [...this.detail.querySelectorAll('button[aria-label]')].find(item => item.getAttribute('aria-label') === actionLabel)?.focus({ preventScroll: true });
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

    renderConversation(request, actor, view) {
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
      if (actions.childElementCount) this.detail.append(actions);
      this.renderDiscussion(request, view);
      if (mutable) this.renderMerge(request, actor);
      this.renderTimeline(request);
    }

    renderDiscussion(request, view) {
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
      for (const comment of request.comments.filter(item => item.thread)) section.append(this.renderThread(comment, request, view));
      this.detail.append(section);
      if (!mutable) return;
      const comment = this.fieldDraft('comment-body', '添加评论');
      section.append(comment.group, button('发表评论', () => {
        const result = this.act('review', { body: comment.field.value, decision: 'comment' }, '发表评论');
        if (result.ok) {
          delete this.drafts['comment-body'];
          this.update();
        }
      }));
    }

    renderThread(comment, request, view) {
      const thread = make('div', 'pr-thread');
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

    renderChecks(request, actor) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '检查结果'));
      const check = request.checks;
      if (check) {
        section.append(make('p', 'pr-muted', '检查 #' + check.token + ' · 版本 ' + check.head + ' + ' + check.base));
        const rows = make('ul', 'pr-check-list');
        for (const [caption, state, detail] of [['合并与冲突标记', check.structure, check.detail], ['模拟业务测试', check.business, check.report]]) {
          const row = make('li', 'pr-check-state');
          row.append(make('strong', '', caption), make('span', 'pr-check-badge ' + state, checkName(state)));
          if (detail) row.append(make('p', '', detail));
          rows.append(row);
        }
        section.append(rows);
      } else {
        section.append(make('p', 'pr-check-state', '当前版本尚无检查结果。'));
      }
      this.detail.append(section);
      if (request.status !== 'open' || actor !== 'integrator') return;
      const controls = make('section', 'pr-card');
      controls.append(make('h4', '', '实验室 · 模拟 CI'), make('p', 'pr-muted', '在这里录入练习用的业务测试结果。'));
      const run = button('运行模拟检查', () => this.act('checks', {}, '运行模拟检查')); run.id = 'pr-run-checks'; run.disabled = request.draft;
      controls.append(run);
      if (check?.business === 'pending') {
        // 报告草稿绑定具体运行，其他身份重跑或版本更新后不能把旧记录带到新检查。
        const reportKey = 'check-report-' + check.token;
        const report = this.fieldDraft('check-report', '模拟测试记录（必填，例如检查场景及预期结果）', 2000, reportKey);
        controls.append(report.group);
        for (const [outcome, caption] of [['success', '模拟测试通过'], ['failure', '模拟测试失败']]) {
          const complete = button(caption, () => {
            const result = this.act('check-result', { token: check.token, outcome, report: report.field.value }, caption);
            if (result.ok) { delete this.drafts[reportKey]; this.update(); }
          });
          complete.id = 'pr-check-' + outcome; controls.append(complete);
        }
      }
      this.detail.append(controls);
    }

    renderMerge(request, actor) {
      const section = make('section', 'pr-card');
      section.append(make('h4', '', '合并状态'));
      const managing = actor === 'integrator';
      const status = this.platform.eligibility(request, actor, managing ? this.drafts.strategy : undefined);
      const reasons = make('ul', 'pr-gates'); reasons.id = 'pr-gates';
      for (const reason of status.reasons) reasons.append(make('li', '', reason));
      section.append(make('p', 'pr-check-state', '有效批准 ' + status.approvals.length + ' / 1'), reasons);
      const checks = request.checks;
      const checkStatus = checks ? '模拟业务测试 · ' + checkName(checks.business) : '当前版本尚无检查结果';
      section.append(make('p', 'pr-check-state', checkStatus), button('查看检查', () => this.selectTab('checks')));
      if (!status.reasons.length) section.append(make('p', 'pr-success', '审核、讨论、同步和模拟检查均满足条件。'));
      if (managing) {
        const strategy = input('select', 'pr-merge-strategy');
        options(strategy, [['merge', '创建合并提交（--no-ff）'], ['squash', '压缩为一个提交'], ['rebase', '变基合并（重写普通提交）']], this.drafts.strategy || 'merge');
        strategy.addEventListener('change', () => { this.drafts.strategy = strategy.value; this.update(); });
        const merge = button('合并 PR', () => this.act('merge', { strategy: strategy.value }, '合并 PR'), 'button primary');
        merge.id = 'pr-merge'; merge.disabled = !status.canMerge;
        section.append(label('合并方式', strategy), merge);
      }
      this.detail.append(section);
      if (actor !== request.author) return;
      const guide = make('details', 'pr-sync-guide'); guide.append(make('summary', '', '需要同步功能分支或处理冲突？'));
      guide.append(make('p', 'pr-muted', '回到作者仓库，在功能分支同步目标。已发布的分支建议 merge；解决冲突后 add、commit 再 push。下列按钮只填命令。'));
      for (const command of ['git fetch origin', 'git switch ' + root.GitCommandAssist.quote(request.source), 'git merge ' + root.GitCommandAssist.quote('origin/' + request.target), 'git push']) {
        guide.append(button(command, () => { this.dialog.close(); this.onCommand(command, request.author); }));
      }
      section.append(guide);
    }

    renderTimeline(request) {
      const section = make('section', 'pr-timeline'); section.append(make('h4', '', '活动记录与审核结论'));
      for (const event of request.timeline) section.append(make('p', '', new Date(event.timestamp).toLocaleTimeString('zh-CN', { hour12: false }) + ' · ' + actorName(event.actor) + '：' + event.message));
      this.detail.append(section);
    }
  }

  root.GitPullRequestView = { View };
})(globalThis);
