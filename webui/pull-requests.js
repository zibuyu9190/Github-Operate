/* PR 是共享平台状态；仅平台合并更新远程，本地仓库仍须 fetch / pull。 */
(function (root) {
  'use strict';
  const { Simulator, ACTORS, hasConflictMarkers, edits } = typeof module !== 'undefined' && module.exports
    ? require('./simulator.js') : root.GitSimulator;
  const clone = value => JSON.parse(JSON.stringify(value));
  const own = (map, key) => Object.hasOwn(map, key);
  const textAt = (tree, path) => tree && own(tree, path) ? tree[path] : undefined;
  const same = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(path => textAt(a, path) === textAt(b, path));
  const lineStats = (baseline, source, files) => {
    let added = 0, removed = 0;
    for (const path of files) {
      for (const change of edits(textAt(baseline, path), textAt(source, path))) {
        removed += change.end - change.start;
        added += change.lines.length;
      }
    }
    return { added, removed };
  };
  const normalizeReviewers = (value, author) => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error('审核人列表格式无效。');
    const result = [];
    for (const actor of value) {
      if (typeof actor !== 'string' || !own(ACTORS, actor)) throw new Error('审核人身份无效。');
      if (actor === author) throw new Error('不能将发起人自己指派为审核人。');
      if (!result.includes(actor)) result.push(actor);
    }
    return result;
  };
  /** 经办人仅标明跟进责任人，不赋予额外审批或合并权限；留空表示未指派。 */
  const normalizeAssignee = (value, fallback = null) => {
    if (value === undefined) return fallback;
    if (value === null || value === '') return null;
    if (typeof value !== 'string' || !own(ACTORS, value)) throw new Error('经办人身份无效。');
    return value;
  };

  function text(value, label, maximum, required = true) {
    if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) {
      throw new Error(label + (required ? '不能为空，' : '') + '最多 ' + maximum + ' 个字符。');
    }
    return value.trim();
  }

  class Platform {
    constructor(sim) { this.sim = sim; }

    /** 状态放入模拟器快照，命令撤销和撤销重置同时恢复 PR、审核、检查及保护规则。 */
    get data() {
      return this.sim.state.pullRequests ||= { nextId: 1, nextRun: 1, protected: false, requests: [] };
    }

    repository() {
      const repository = Object.create(Simulator.prototype);
      repository.state = { commits: this.sim.state.remote.commits };
      return repository;
    }

    request(id) {
      const request = this.data.requests.find(item => item.id === Number(id));
      if (!request) throw new Error('PR 不存在，可能已被撤销或场景已重置。');
      return request;
    }

    event(request, actor, message) {
      request.timeline.push({ actor, message, timestamp: Date.now() });
    }

    /** 推送只更新开放 PR；外部合并冻结合入前的比较范围，保留可供复查的文件与提交历史。 */
    sync() {
      const { branches, commits } = this.sim.state.remote;
      const repository = this.repository();
      for (const request of this.data.requests.filter(item => item.status === 'open')) {
        const head = own(branches, request.source) ? branches[request.source] : null;
        const base = own(branches, request.target) ? branches[request.target] : null;
        const previousBase = request.base || request.lastBase;
        // 仅当来源保持不变且目标从未包含来源推进为包含来源时判为外部合入；避免来源回退及二次同步被误判为已合并。
        const merged = Boolean(
          head &&
          base &&
          previousBase &&
          own(commits, head) &&
          own(commits, base) &&
          own(commits, previousBase) &&
          head === request.head &&
          base !== request.base &&
          !repository.isAncestor(head, previousBase) &&
          repository.isAncestor(head, base)
        );
        if (request.head !== head) {
          request.reviews.filter(review => review.decision === 'approve').forEach(review => { review.dismissed = true; });
          this.event(request, null, '来源分支更新：' + (request.head || '已删除') + ' → ' + (head || '已删除') + '；旧批准失效，需要重新审核。');
        }
        if (request.base !== base) {
          this.event(request, null, '目标分支更新：' + (request.base || '已删除') + ' → ' + (base || '已删除') + '；检查结果已过期。');
        }
        if (request.head !== head || request.base !== base) request.checks = null;
        request.head = head;
        if (merged) {
          // 目标已经包含来源时，用新目标计算三点差异会得到空集；删除后重建也保留最后可用基线。
          request.base ||= request.lastBase;
          request.status = 'merged';
          request.merged = { id: base, actor: null, strategy: 'external' };
          this.event(request, null, '来源提交已通过其他路径合入目标分支。');
        } else {
          request.base = base;
          if (base) request.lastBase = base;
        }
      }
    }

    /** PR 差异采用共同祖先到来源分支；预合并使用目标的最新远程快照，始终只读。 */
    inspect(request) {
      const repository = this.repository(), objects = this.sim.state.remote.commits;
      const result = { request, reasons: [], commits: [], files: [], added: 0, removed: 0, mergeBase: null, tree: null, conflict: null };
      if (!request.head || !request.base || !objects[request.head] || !objects[request.base]) {
        result.reasons.push('来源或目标远程分支不存在。');
        return result;
      }
      try {
        result.mergeBase = repository.mergeBase(request.base, request.head);
        const baseline = objects[result.mergeBase].tree, source = objects[request.head].tree;
        const baseHistory = repository.ancestors(request.base);
        result.commits = [...repository.ancestors(request.head)].filter(id => !baseHistory.has(id)).map(id => objects[id]).sort((a, b) => a.order - b.order);
        result.files = [...new Set([...Object.keys(baseline), ...Object.keys(source)])].filter(path => textAt(baseline, path) !== textAt(source, path)).sort();
        Object.assign(result, lineStats(baseline, source, result.files));
        const merged = repository.mergeTrees(baseline, objects[request.base].tree, source, request.source);
        result.tree = merged.tree;
        if (Object.keys(merged.conflicts).length) result.conflict = '存在合并冲突：' + Object.keys(merged.conflicts).join('、');
      } catch (error) {
        result.conflict = error.message;
      }
      return result;
    }

    /** 发起页实时预览只读比较远程分支，不修改任何状态或消耗提交编号。 */
    preview(source, target) {
      const { branches } = this.sim.state.remote;
      if (typeof source !== 'string' || typeof target !== 'string' || !own(branches, source) || !own(branches, target) || source === target) {
        return { ok: false, error: '请选择两个不同且已推送到远程的分支。', commits: [], files: [], added: 0, removed: 0, mergeBase: null, conflict: null, behind: false };
      }
      const head = branches[source], base = branches[target];
      if (this.repository().isAncestor(head, base)) {
        return { ok: false, error: '来源没有尚未合入目标的提交。', head, base, commits: [], files: [], added: 0, removed: 0, mergeBase: null, conflict: null, behind: false };
      }
      const duplicate = this.data.requests.find(item => item.status === 'open' && item.source === source && item.target === target);
      const view = this.inspect({ source, target, head, base });
      const behind = !this.repository().isAncestor(base, head);
      return {
        ok: !duplicate && Boolean(view.mergeBase),
        error: duplicate ? '相同来源与目标已有开放合并请求 !' + duplicate.id + '，请直接更新原请求。' : view.reasons[0] || (!view.mergeBase ? view.conflict : ''),
        source, target, head, base, behind, ...view
      };
    }

    /** 判断已关闭 PR 的可重开状态，区分外部合入与来源撤回，供重开校验与页面共用。 */
    reopenState(request) {
      const { branches, commits } = this.sim.state.remote;
      const hasSource = own(branches, request.source);
      const hasTarget = own(branches, request.target);
      if (!hasSource && !hasTarget) {
        return { canReopen: false, reason: 'missing-both', message: '来源与目标远程分支均已删除，无法重开。' };
      }
      if (!hasSource) {
        return { canReopen: false, reason: 'missing-source', message: '来源远程分支 ' + request.source + ' 已删除，无法重开。' };
      }
      if (!hasTarget) {
        return { canReopen: false, reason: 'missing-target', message: '目标远程分支 ' + request.target + ' 已删除，无法重开。' };
      }
      const head = branches[request.source], base = branches[request.target];
      const repository = this.repository();
      if (repository.isAncestor(head, base)) {
        const previousBase = request.base || request.lastBase;
        const mergedExternally = Boolean(
          request.head &&
          previousBase &&
          own(commits, request.head) &&
          own(commits, previousBase) &&
          own(commits, base) &&
          !repository.isAncestor(request.head, previousBase) &&
          repository.isAncestor(request.head, base)
        );
        return mergedExternally
          ? { canReopen: false, reason: 'merged-externally', message: '来源提交已合入目标，不能重新打开此 PR；请在新分支继续修改。' }
          : { canReopen: false, reason: 'no-commits', message: '来源当前没有尚未合入目标的提交，无法重新打开；请推送新提交或使用新分支。' };
      }
      const duplicate = this.data.requests.find(item => item.id !== request.id && item.status === 'open' && item.source === request.source && item.target === request.target);
      if (duplicate) {
        return { canReopen: false, reason: 'duplicate', duplicateId: duplicate.id, message: '已有相同来源和目标的开放合并请求 !' + duplicate.id + '。' };
      }
      return { canReopen: true, reason: 'ok', message: '远程来源分支与提交仍保留。' };
    }

    /** 阻止作者自批；旧批准不计数，要求修改持续有效，须由同一审核人重新批准解除。 */
    eligibility(request, actor, strategy = 'merge', inspected = null) {
      const view = inspected || this.inspect(request), reasons = [...view.reasons];
      if (request.status !== 'open') reasons.push('PR 已关闭或已合并。');
      if (request.draft) reasons.push('草稿 PR 尚未准备好审核。');
      if (!view.commits.length) reasons.push('来源没有尚未合入目标的提交。');
      if (view.conflict) reasons.push(view.conflict);
      if (request.base && request.head && !this.repository().isAncestor(request.base, request.head)) {
        reasons.push('来源分支落后于目标，请 fetch 后在功能分支合入最新目标并推送，再重新审核和检查。');
      }
      const latest = new Map();
      request.reviews.filter(review => review.decision !== 'comment').forEach(review => latest.set(review.actor, review));
      // 缺失分支或基线时两处 null 不得互相等价为有效批准。
      const approvals = request.head && view.mergeBase
        ? [...latest.values()].filter(review => !review.dismissed && review.decision === 'approve' && review.actor !== request.author &&
            review.head === request.head && review.mergeBase === view.mergeBase)
        : [];
      if (!approvals.length) reasons.push('需要至少一位其他身份批准最新改动。');
      if ([...latest.values()].some(review => review.decision === 'changes')) reasons.push('仍有审核人要求修改，请该审核人重新审核。');
      if (request.comments.some(comment => comment.thread && !comment.resolved)) reasons.push('还有未解决的审核讨论。');
      const checks = request.checks;
      if (!checks || checks.head !== request.head || checks.base !== request.base) reasons.push('最新来源与目标组合尚未完成模拟检查。');
      else {
        if (checks.structure !== 'success') reasons.push('合并与冲突标记检查失败：' + checks.detail);
        if (checks.business !== 'success') reasons.push(checks.business === 'pending' ? '模拟业务测试仍在等待结果。' : '模拟业务测试失败：' + checks.report);
      }
      if (!['merge', 'squash', 'rebase'].includes(strategy)) reasons.push('未知合并方式。');
      if (strategy === 'rebase' && view.commits.some(commit => commit.parents.length > 1)) reasons.push('教学版不能重放合并提交，请选择合并提交或压缩合并。');
      return { ...view, approvals, reasons, canMerge: actor === 'integrator' && !reasons.length };
    }

    /** 平台操作失败整体回滚；不保存任何身份的文件草稿，也不修改本地引用。 */
    execute(actor, action, payload = {}) {
      const before = this.sim.snapshot();
      try {
        if (typeof actor !== 'string' || !own(ACTORS, actor)) throw new Error('无效身份。');
        this.sync();
        const output = this.dispatch(actor, action, payload);
        const requestId = action === 'protection' ? undefined : action === 'create' ? this.data.requests.at(-1).id : Number(payload.id);
        return { ok: true, actor, requestId, command: { name: 'pr', action }, output, explanation: output, before, after: this.sim.snapshot() };
      } catch (error) {
        this.sim.state = before;
        return { ok: false, actor, command: { name: 'pr', action }, output: error.message, explanation: '平台操作未执行，练习状态保持不变。', before, after: before };
      }
    }

    dispatch(actor, action, payload) {
      if (action === 'protection') {
        if (actor !== 'integrator') throw new Error('只有合并负责人可以配置分支保护。');
        this.data.protected = Boolean(payload.enabled);
        return this.data.protected ? '已保护 main、dev：所有身份的直接推送均被拒绝，请通过 PR 合入。' : '已关闭 main、dev 的直接推送保护，恢复普通命令练习。';
      }
      if (action === 'create') return this.create(actor, payload);
      const request = this.request(payload.id);
      if (payload.version) {
        if (payload.version.head !== request.head || payload.version.base !== request.base) {
          throw new Error('PR 版本已变化，请刷新并检查最新改动后重试。');
        }
        if (payload.version.mergeBase !== undefined && payload.version.mergeBase !== this.inspect(request).mergeBase) {
          throw new Error('PR 版本已变化，请刷新并检查最新改动后重试。');
        }
      }
      if (action === 'delete-source') {
        if (actor !== request.author && actor !== 'integrator') throw new Error('只有作者或合并负责人可以清理来源分支。');
        if (request.status !== 'merged') throw new Error('请先完成合并，再清理来源分支。');
        if (['main', 'dev'].includes(request.source)) throw new Error('公共分支 main、dev 不在此处删除。');
        if (this.data.requests.some(item => item.status === 'open' && [item.source, item.target].includes(request.source))) throw new Error('其他开放 PR 仍在使用该分支，暂不能删除。');
        const branches = this.sim.state.remote.branches;
        if (!own(branches, request.source)) throw new Error('来源远程分支已删除。');
        if (branches[request.source] !== request.head) throw new Error('来源分支在合并后有新提交，请先检查并保存，不能删除。');
        delete branches[request.source];
        this.event(request, actor, '删除远程来源分支 ' + request.source + '，各本地分支仍保留。');
        return '已删除远程 ' + request.source + '；本地分支不会自动删除。';
      }
      if (action === 'reopen') {
        if (actor !== request.author && actor !== 'integrator') throw new Error('只有作者或合并负责人可以重开。');
        if (request.status !== 'closed') throw new Error('只有未合并且已关闭的 PR 可以重开。');
        const state = this.reopenState(request);
        if (!state.canReopen) throw new Error(state.message);
        request.status = 'open';
        this.event(request, actor, '重新打开 PR。');
        this.sync();
        return '已重新打开合并请求 !' + request.id;
      }
      if (request.status !== 'open') throw new Error('PR 已关闭或已合并，不能继续此操作。');
      // 手工录入模拟 CI 是负责人操作，所有参与者可以读取检查状态。
      if (['checks', 'check-result'].includes(action) && actor !== 'integrator') {
        throw new Error('只有合并负责人可以运行模拟检查和记录结果。');
      }
      if (action === 'edit' || action === 'draft' || action === 'close' || action === 'reviewers' || action === 'assignee') {
        if (actor !== request.author && actor !== 'integrator') throw new Error('只有作者或合并负责人可以修改 PR 状态。');
        if (action === 'edit') {
          request.title = text(payload.title, '标题', 160); request.body = text(payload.body ?? '', '说明', 4000, false);
          this.event(request, actor, '更新 PR 标题和说明。');
        } else if (action === 'reviewers') {
          request.reviewers = normalizeReviewers(payload.reviewers, request.author);
          this.event(request, actor, '更新审核人：' + (request.reviewers.length ? request.reviewers.map(item => ACTORS[item].button).join('、') : '未指定') + '。');
        } else if (action === 'assignee') {
          request.assignee = normalizeAssignee(payload.assignee, null);
          this.event(request, actor, '更新经办人：' + (request.assignee ? ACTORS[request.assignee].button : '未指派') + '。');
        } else if (action === 'draft') {
          request.draft = Boolean(payload.draft);
          if (!request.draft) {
            const cleaned = request.title.replace(/^\s*(?:Draft:|\[Draft\]|\(Draft\))\s*/i, '').trim();
            if (cleaned) request.title = cleaned;
          }
          this.event(request, actor, request.draft ? '转为草稿。' : '标记为准备好审核。');
        } else {
          request.status = 'closed'; this.event(request, actor, '关闭 PR，分支和提交保留。');
        }
        return '已更新合并请求 !' + request.id;
      }
      if (action === 'review') {
        const body = text(payload.body || '', '审核意见', 2000, payload.decision !== 'approve');
        if (!['approve', 'changes', 'comment'].includes(payload.decision)) throw new Error('请选择有效审核结论。');
        if (payload.decision !== 'comment' && actor === request.author) throw new Error('作者不能批准自己的 PR 或要求自己修改，请切换其他身份。');
        if (payload.decision !== 'comment' && request.draft) throw new Error('请先将草稿标记为准备好审核。');
        const view = this.inspect(request);
        if (payload.decision !== 'comment' && (!request.head || !request.base || !view.mergeBase)) {
          throw new Error('来源或目标远程分支不可用，无法提交正式审核结论；请先恢复分支后再审核。');
        }
        if (payload.decision === 'approve' && !view.commits.length) {
          throw new Error('来源当前没有尚未合入目标的提交，暂不能批准。');
        }
        request.reviews.push({ actor, decision: payload.decision, body, head: request.head, mergeBase: view.mergeBase });
        this.event(request, actor, ({ approve: '批准改动', changes: '要求修改', comment: '提交审核评论' })[payload.decision] + (body ? '：' + body : ''));
        return '已提交合并请求 !' + request.id + ' 的审核。';
      }
      if (action === 'comment') return this.comment(request, actor, payload);
      if (action === 'resolve') {
        const comment = request.comments.find(item => item.id === Number(payload.comment));
        if (!comment?.thread) throw new Error('审核讨论不存在。');
        comment.resolved = Boolean(payload.resolved);
        this.event(request, actor, comment.resolved ? '解决讨论 #' + comment.id : '重新打开讨论 #' + comment.id);
        return '已更新讨论状态。';
      }
      if (action === 'reply') {
        const comment = request.comments.find(item => item.id === Number(payload.comment));
        if (!comment?.thread) throw new Error('审核讨论不存在。');
        const body = text(payload.body, '回复内容', 2000);
        (comment.replies ||= []).push({ actor, body, head: request.head });
        this.event(request, actor, '回复讨论 #' + comment.id + '：' + body);
        return '已回复审核讨论。';
      }
      if (action === 'checks') return this.startChecks(request, actor);
      if (action === 'check-result') {
        const check = request.checks;
        if (!check || payload.token !== check.token || check.head !== request.head || check.base !== request.base) throw new Error('检查运行已过期，请针对最新版本重新运行检查。');
        // 已结束的运行保留结论；重试产生新 token，避免把失败记录直接改写为通过。
        if (check.business !== 'pending') throw new Error('本轮检查已经结束，请重新运行模拟检查后再提交结果。');
        if (!['success', 'failure'].includes(payload.outcome)) throw new Error('请选择模拟测试结果。');
        check.report = text(payload.report || '', '测试说明', 2000);
        check.business = payload.outcome;
        this.event(request, actor, '检查 #' + check.token + ' 模拟业务测试' + (check.business === 'success' ? '通过' : '失败') + '（未运行真实构建或 CI）。' + check.report);
        return '已记录模拟测试结果，不代表真实构建或业务测试通过。';
      }
      if (action === 'merge') return this.merge(request, actor, payload.strategy || 'merge', Boolean(payload.deleteSource));
      throw new Error('未知平台操作。');
    }

    create(actor, payload) {
      const title = text(payload.title, '标题', 160), body = text(payload.body || '', '说明', 4000, false);
      const { branches } = this.sim.state.remote, { source, target } = payload;
      if (typeof source !== 'string' || typeof target !== 'string' || !own(branches, source) || !own(branches, target) || source === target) throw new Error('请选择两个不同且已推送到远程的分支。');
      if (this.repository().isAncestor(branches[source], branches[target])) throw new Error('来源没有尚未合入目标的提交。');
      this.repository().mergeBase(branches[source], branches[target]);
      if (this.data.requests.some(request => request.status === 'open' && request.source === source && request.target === target)) throw new Error('相同来源与目标已有开放 PR，请更新原 PR。');
      const assignee = normalizeAssignee(payload.assignee, actor);
      const reviewers = normalizeReviewers(payload.reviewers, actor);
      const deleteSource = Boolean(payload.deleteSource) && !['main', 'dev'].includes(source);
      const squash = Boolean(payload.squash);
      const request = { id: this.data.nextId++, title, body, source, target, author: actor, assignee, reviewers, deleteSource, squash,
        draft: Boolean(payload.draft), status: 'open', head: branches[source], base: branches[target], lastBase: branches[target],
        reviews: [], comments: [], checks: null, timeline: [], merged: null };
      this.data.requests.push(request);
      this.event(request, actor, '创建' + (request.draft ? '草稿 ' : '') + 'PR。' + (reviewers.length ? '指派审核人：' + reviewers.map(item => ACTORS[item].button).join('、') + '。' : ''));
      return '已创建合并请求 !' + request.id + '：' + source + ' → ' + target;
    }

    /** 讨论保留提交版本和可选文件位置；后续推送不自动消除未解决的问题。 */
    comment(request, actor, payload) {
      const body = text(payload.body, '讨论内容', 2000), path = payload.path || '';
      const view = this.inspect(request);
      if (path && !view.files.includes(path)) throw new Error('请选择当前 PR 中发生变化的文件。');
      const hasLine = payload.line !== undefined && payload.line !== null && String(payload.line).trim() !== '';
      const line = hasLine ? Number(payload.line) : null;
      const side = payload.side ?? null;
      if (hasLine && (!['number', 'string'].includes(typeof payload.line) || !Number.isSafeInteger(line) || line < 1)) throw new Error('行号必须是正整数。');
      if (hasLine && !path) throw new Error('行号需要配合文件路径使用。');
      if (side !== null && (!hasLine || !['old', 'new'].includes(side))) throw new Error('请选择有效的旧行或新行。');
      if (hasLine) {
        const objects = this.sim.state.remote.commits;
        // 新讨论精确绑定差异的一侧；旧格式仍允许只提供行号。
        const oldText = textAt(objects[view.mergeBase]?.tree, path);
        const newText = textAt(objects[request.head]?.tree, path);
        const contents = side === 'old' ? [oldText] : side === 'new' ? [newText] : [oldText, newText];
        if (!contents.some(content => typeof content === 'string' && line <= (content.match(/[^\n]*\n|[^\n]+$/g) || []).length)) throw new Error('行号超出文件范围。');
      }
      request.comments.push({ id: request.comments.length + 1, actor, body, path, line, head: request.head,
        ...(side && { side, mergeBase: view.mergeBase }), thread: Boolean(payload.thread), resolved: false });
      this.event(request, actor, '添加' + (payload.thread ? '审核讨论' : '评论') + (path ? ' · ' + path + (line ? ':' + line : '') : '') + '：' + body);
      return '已添加合并请求 !' + request.id + ' 的讨论。';
    }

    /** 自动检查只验证虚拟合并和文本标记；业务测试结果由明确标注的模拟 CI 控制台提供。 */
    startChecks(request, actor) {
      if (request.draft) throw new Error('草稿不会启动本练习的检查，请先标记为准备好审核。');
      const view = this.inspect(request), markers = Object.entries(view.tree || {}).filter(([, content]) => hasConflictMarkers(content)).map(([path]) => path);
      const detail = view.reasons.join('；') || view.conflict || (markers.length ? '仍有冲突标记：' + markers.join('、') : '');
      request.checks = { token: this.data.nextRun++, head: request.head, base: request.base,
        structure: detail ? 'failure' : 'success', detail, business: 'pending', report: '' };
      this.event(request, actor, '运行模拟检查 #' + request.checks.token + '，版本 ' + request.head + ' + ' + request.base +
        '；合并与标记检查' + (detail ? '失败：' + detail : '通过') + '；等待模拟业务测试结果。');
      return '合并与冲突标记检查' + (detail ? '失败：' + detail : '通过') + '。模拟业务测试正在等待结果。';
    }

    /** 平台原子合并仅移动远程目标；重新核验最新版本与门禁，不复用旧的“可合并”按钮结果。 */
    merge(request, actor, strategy, deleteSource = false) {
      if (actor !== 'integrator') throw new Error('只有合并负责人可以执行平台合并。');
      const view = this.eligibility(request, actor, strategy);
      if (!view.canMerge) throw new Error('暂不能合并：' + view.reasons.join('；'));
      const message = request.title + ' (!' + request.id + ')';
      let id;
      if (strategy === 'merge') id = this.sim.newCommit(view.tree, [request.base, request.head], 'Merge MR !' + request.id + ': ' + request.title, true);
      else if (strategy === 'squash') id = this.sim.newCommit(view.tree, [request.base], message, true);
      else {
        let tree = clone(this.sim.state.remote.commits[request.base].tree);
        id = request.base;
        for (const commit of view.commits) {
          const objects = this.sim.state.remote.commits;
          const parent = objects[commit.parents[0]]?.tree || {};
          const merged = this.repository().mergeTrees(parent, tree, commit.tree, commit.id);
          if (Object.keys(merged.conflicts).length) throw new Error('变基合并出现冲突，请在功能分支解决后重新推送。');
          if (!same(tree, merged.tree)) id = this.sim.newCommit(merged.tree, [id], commit.message, true);
          tree = merged.tree;
        }
        if (!same(tree, view.tree)) throw new Error('重放结果与预览不一致，请选择其他合并方式。');
      }
      this.sim.state.remote.branches[request.target] = id;
      request.status = 'merged'; request.merged = { id, actor, strategy };
      this.event(request, actor, '通过 ' + strategy + ' 合并至 ' + request.target + ' · ' + id + '。本地仓库尚未同步。');
      this.sync();
      let cleaned = '';
      if (deleteSource && !['main', 'dev'].includes(request.source)) {
        const branches = this.sim.state.remote.branches;
        const inUse = this.data.requests.some(item => item.status === 'open' && [item.source, item.target].includes(request.source));
        if (!inUse && own(branches, request.source) && branches[request.source] === request.head) {
          delete branches[request.source];
          this.event(request, actor, '合并后自动删除远程来源分支 ' + request.source + '，各本地分支仍保留。');
          cleaned = '已自动删除远程 ' + request.source + '。';
        }
      }
      return '合并请求 !' + request.id + ' 已合并到远程 ' + request.target + '：' + id + '。' + cleaned + '请各身份 fetch 后同步本地分支。';
    }
  }

  const api = { Platform };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GitPullRequests = api;
})(globalThis);
