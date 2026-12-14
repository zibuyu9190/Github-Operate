const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Simulator, RemoteWorkspace } = require('../simulator.js');
const { Platform } = require('../pull-requests.js');

function fixture() {
  const sim = new Simulator(), platform = new Platform(sim);
  platform.data;
  const run = command => {
    const result = sim.execute(command); assert.equal(result.ok, true, command + '\n' + result.output); return result;
  };
  const act = (action, payload = {}, actor = 'integrator', ok = true) => {
    const result = platform.execute(actor, action, payload);
    assert.equal(result.ok, ok, action + '\n' + result.output);
    return result;
  };
  const feature = (name = 'feature-order', file = 'order.txt', content = '订单功能\n') => {
    run('git switch dev'); run('git switch -c ' + name);
    sim.editFile(file, content); run('git add .'); run('git commit -m "实现功能"'); run('git push -u origin ' + name);
  };
  const create = (source = 'feature-order', extra = {}) => {
    act('create', { title: '功能 PR', body: '说明与验证记录', source, target: 'dev', ...extra }, 'local');
    return platform.data.requests.at(-1).id;
  };
  const ready = id => {
    act('review', { id, decision: 'approve' }, 'remote');
    act('checks', { id });
    act('check-result', { id, token: platform.request(id).checks.token, outcome: 'success', report: '模拟订单和购物车关联测试通过' });
  };
  return { sim, platform, run, act, feature, create, ready };
}

test('外部合并冻结审核范围，后续推送及删除来源不会清空已合并 PR 的文件和提交', () => {
  const f = fixture(); f.feature(); const id = f.create();
  const before = f.platform.inspect(f.platform.request(id));
  f.run('git switch dev'); f.run('git merge --no-ff feature-order'); f.run('git push'); f.platform.sync();
  const request = f.platform.request(id), merged = f.platform.inspect(request);
  assert.equal(request.status, 'merged');
  assert.deepEqual(merged.files, before.files);
  assert.deepEqual(merged.commits.map(item => item.id), before.commits.map(item => item.id));
  f.sim.simulateRemote('dev'); f.platform.sync(); f.act('delete-source', { id });
  assert.deepEqual(f.platform.inspect(f.platform.request(id)).files, before.files);
});

test('已经通过外部路径合入目标的已关闭 PR 拒绝重开，失败不污染状态或时间线', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.act('close', { id }, 'local');
  f.run('git switch dev'); f.run('git merge --no-ff feature-order'); f.run('git push');
  const before = f.sim.snapshot();
  const result = f.act('reopen', { id }, 'local', false);
  assert.match(result.output, /已合入.*不能重新打开/);
  assert.deepEqual(f.sim.snapshot(), before);
});

test('重开事件先于关闭期间的分支更新，同时变动的来源和目标均记录', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.act('close', { id }, 'local');
  f.sim.simulateRemote('feature-order'); f.sim.simulateRemote('dev');
  const start = f.platform.request(id).timeline.length;
  f.act('reopen', { id }, 'local');
  const events = f.platform.request(id).timeline.slice(start).map(item => item.message);
  assert.match(events[0], /重新打开/);
  assert.ok(events.some(item => item.includes('来源分支更新')));
  assert.ok(events.some(item => item.includes('目标分支更新')));
});

test('目标删除后重建的外部合并保留最后有效审核基线，事件不输出 null', () => {
  const f = fixture(); f.feature(); const id = f.create();
  delete f.sim.state.remote.branches.dev; f.platform.sync();
  f.sim.state.remote.branches.dev = f.sim.state.remote.branches['feature-order']; f.platform.sync();
  const request = f.platform.request(id);
  assert.equal(request.status, 'merged');
  assert.deepEqual(f.platform.inspect(request).files, ['order.txt']);
  assert.ok(request.timeline.some(item => item.message.includes('目标分支更新：已删除 → C3')));
  assert.ok(!request.timeline.some(item => item.message.includes('null')));
});

test('行号按值校验并准确提示，数字 0 与非法输入不能混淆为缺少文件', () => {
  const f = fixture(); f.feature(); const id = f.create();
  for (const line of ['0', 0, 'abc', -1, '1.5', true]) {
    const before = f.sim.snapshot();
    assert.match(f.act('comment', { id, body: '非法位置', path: 'order.txt', line }, 'remote', false).output, /行号必须是正整数/);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  assert.match(f.act('comment', { id, body: '缺少文件', line: '1' }, 'remote', false).output, /行号需要配合文件路径/);
  f.act('comment', { id, body: '正确位置', path: 'order.txt', line: 1 }, 'remote');
});

test('平台操作返回实际 PR 编号，编辑省略说明时接受空说明', () => {
  const f = fixture(); f.feature();
  const result = f.act('create', { title: '第一份', source: 'feature-order', target: 'dev' }, 'local');
  assert.equal(result.requestId, 1);
  f.act('edit', { id: result.requestId, title: '只改标题' }, 'local');
  assert.equal(f.platform.request(1).body, '');
  assert.equal(f.act('protection', { enabled: true }).requestId, undefined);
});

test('创建 PR 只读取远程提交；拒绝未推送、无改动、同分支和重复申请', () => {
  const f = fixture();
  f.run('git switch -c unpublished');
  for (const source of ['unpublished', 'main', 'dev', '__proto__']) {
    const before = f.sim.snapshot();
    f.act('create', { source, target: 'dev', title: '无效 PR' }, 'local', false);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  f.feature(); const id = f.create();
  assert.equal(id, 1);
  const view = f.platform.inspect(f.platform.request(id));
  assert.deepEqual(view.files, ['order.txt']); assert.equal(view.mergeBase, 'C2');
  assert.deepEqual(view.commits.map(commit => commit.id), ['C3']);
  f.sim.editFile('unpublished.txt', '未提交或未推送\n');
  assert.deepEqual(f.platform.inspect(f.platform.request(id)).files, ['order.txt']);
  const before = f.sim.snapshot();
  f.act('create', { source: 'feature-order', target: 'dev', title: '重复' }, 'remote', false);
  assert.deepEqual(f.sim.snapshot(), before);
});

test('草稿可评论但不能批准或合并；作者不能自批，其他身份可审核', () => {
  const f = fixture(); f.feature(); const id = f.create(undefined, { draft: true });
  f.act('review', { id, decision: 'approve' }, 'remote', false);
  f.act('checks', { id }, 'integrator', false);
  f.act('review', { id, decision: 'comment', body: '先补验证说明' }, 'local');
  f.act('merge', { id }, 'integrator', false);
  f.act('draft', { id, draft: false }, 'remote', false);
  f.act('draft', { id, draft: false }, 'local');
  f.act('review', { id, decision: 'approve' }, 'local', false);
  f.act('review', { id, decision: 'changes', body: '修改' }, 'local', false);
  f.act('review', { id, decision: 'approve' }, 'remote');
});

test('来源更新永久废弃旧批准与检查；不能通过退回同一来源 ID 恢复批准', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.ready(id);
  const old = f.platform.request(id).head;
  f.sim.editFile('order.txt', '订单第二版\n'); f.run('git add .'); f.run('git commit -m "修正"'); f.run('git push');
  f.platform.sync();
  assert.equal(f.platform.request(id).checks, null);
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').approvals.length, 0);
  f.sim.state.remote.branches['feature-order'] = old; f.platform.sync();
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').approvals.length, 0);
  f.act('merge', { id }, 'integrator', false);
});

test('目标前进使检查过期并要求同步功能分支，精确版本校验拒绝旧页面审核', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.ready(id);
  const old = { head: f.platform.request(id).head, base: f.platform.request(id).base };
  f.sim.simulateRemote('dev'); f.platform.sync();
  const view = f.platform.eligibility(f.platform.request(id), 'integrator');
  assert.ok(view.reasons.some(reason => reason.includes('落后')));
  assert.equal(f.platform.request(id).checks, null);
  f.act('review', { id, decision: 'approve', version: old }, 'remote', false);
  f.act('merge', { id }, 'integrator', false);
  f.run('git fetch'); f.run('git merge origin/dev'); f.run('git push'); f.platform.sync();
  f.ready(id);
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').canMerge, true);
});

test('新一轮检查拒绝旧运行的乱序结果；失败、等待和空报告不能伪造通过', () => {
  const f = fixture(); f.feature(); const id = f.create();
  const initial = f.sim.snapshot();
  f.act('checks', { id }, 'local', false);
  f.act('checks', { id }, 'remote', false);
  assert.deepEqual(f.sim.snapshot(), initial);
  f.act('checks', { id }); const stale = f.platform.request(id).checks.token;
  f.act('checks', { id }); const token = f.platform.request(id).checks.token;
  const pending = f.sim.snapshot();
  for (const actor of ['local', 'remote']) {
    f.act('check-result', { id, token, outcome: 'success', report: '必须由负责人录入' }, actor, false);
  }
  assert.deepEqual(f.sim.snapshot(), pending);
  f.act('check-result', { id, token: stale, outcome: 'success', report: '旧结果' }, 'integrator', false);
  f.act('check-result', { id, token, outcome: 'success', report: '' }, 'integrator', false);
  f.act('check-result', { id, token, outcome: 'failure', report: '订单测试失败' });
  f.act('review', { id, decision: 'approve' }, 'remote');
  f.act('merge', { id }, 'integrator', false);
  const failed = f.sim.snapshot();
  f.act('check-result', { id, token, outcome: 'success', report: '不能覆盖已结束运行' }, 'integrator', false);
  assert.deepEqual(f.sim.snapshot(), failed);
  f.act('checks', { id });
  f.act('check-result', { id, token: f.platform.request(id).checks.token, outcome: 'success', report: '重新模拟测试通过' });
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').canMerge, true);
});

test('要求修改不会因别人批准或来源更新自动解除，原审核人批准后才解除', () => {
  const f = fixture(); f.feature(); const id = f.create();
  f.act('review', { id, decision: 'changes', body: '请补边界测试' }, 'remote');
  f.sim.editFile('order.txt', '增加边界处理\n'); f.run('git add .'); f.run('git commit -m "补边界"'); f.run('git push'); f.platform.sync();
  f.act('review', { id, decision: 'approve' }, 'integrator');
  f.act('checks', { id }); f.act('check-result', { id, token: f.platform.request(id).checks.token, outcome: 'success', report: '边界场景通过' });
  f.act('merge', { id }, 'integrator', false);
  f.act('review', { id, decision: 'approve' }, 'remote');
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').canMerge, true);
});

test('文件行讨论、回复与解决状态参与门禁；旧版本讨论仍保留，非法位置整体拒绝', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.ready(id);
  for (const location of [{ path: 'missing.txt' }, { path: 'order.txt', line: 100 }, { path: 'order.txt', line: '-1' }, { line: 'abc' }]) {
    const before = f.sim.snapshot();
    f.act('comment', { id, body: '位置无效', thread: true, ...location }, 'remote', false);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  const location = { id, path: 'order.txt', line: 1, body: '核对新文件第一行', thread: true };
  const original = f.sim.snapshot();
  f.act('comment', { ...location, side: 'old' }, 'remote', false);
  assert.deepEqual(f.sim.snapshot(), original);
  f.act('comment', { ...location, side: 'new' }, 'remote');
  const anchored = f.platform.request(id).comments.at(-1);
  assert.equal(anchored.side, 'new');
  assert.equal(anchored.mergeBase, 'C2');
  f.act('resolve', { id, comment: 1, resolved: true }, 'local');
  f.act('comment', { id, body: '确认订单边界', path: 'order.txt', line: 1, thread: true }, 'remote');
  f.act('reply', { id, comment: 2, body: '已经验证' }, 'local');
  f.act('merge', { id }, 'integrator', false);
  f.act('resolve', { id, comment: 2, resolved: true }, 'local');
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').canMerge, true);
  f.act('resolve', { id, comment: 2, resolved: false }, 'remote');
  f.act('merge', { id }, 'integrator', false);
});

for (const strategy of ['merge', 'squash', 'rebase']) test(strategy + ' 平台合并原子更新远程，保留来源分支和全部本地状态', () => {
  const f = fixture(); f.feature();
  f.sim.editFile('order.txt', '第二版\n'); f.run('git add .'); f.run('git commit -m "第二次提交"'); f.run('git push');
  const id = f.create(); f.ready(id);
  const before = f.sim.snapshot(), head = before.remote.branches['feature-order'];
  f.act('merge', { id, strategy });
  const after = f.sim.snapshot(), tip = after.remote.branches.dev;
  for (const key of Object.keys(before).filter(key => !['remote', 'nextId', 'pullRequests'].includes(key))) assert.deepEqual(after[key], before[key], key);
  assert.equal(after.remote.branches['feature-order'], head);
  assert.deepEqual(after.remote.commits[tip].tree, before.remote.commits[head].tree);
  assert.deepEqual(after.remote.commits[tip].parents.length, strategy === 'merge' ? 2 : 1);
  assert.equal(after.nextId - before.nextId, strategy === 'rebase' ? 2 : 1);
  if (strategy === 'merge') assert.deepEqual(after.remote.commits[tip].parents, [before.remote.branches.dev, head]);
  else assert.equal(f.sim.isAncestor(head, tip, after.remote.commits), false);
  const merged = f.sim.snapshot();
  f.act('merge', { id, strategy }, 'integrator', false); assert.deepEqual(f.sim.snapshot(), merged);
  assert.equal(f.platform.request(id).status, 'merged');
});

test('冲突与残留标记不会被模拟业务测试通过覆盖；预览不生成对象或消耗编号', () => {
  const f = fixture(); f.feature('feature-order', 'hello.txt', '订单文本\n'); const id = f.create();
  f.act('review', { id, decision: 'approve' }, 'remote');
  f.sim.simulateRemote('dev');
  const objects = f.sim.state.remote.commits;
  objects[f.sim.state.remote.branches.dev].tree['hello.txt'] = '另一个版本\n';
  f.platform.sync();
  const before = f.sim.snapshot(); assert.match(f.platform.inspect(f.platform.request(id)).conflict, /冲突/); assert.deepEqual(f.sim.snapshot(), before);
  const marker = fixture(); marker.feature('feature-order', 'order.txt', '<<<<<<< HEAD\n残留标记\n=======\n内容\n>>>>>>> other\n');
  const markerId = marker.create(); marker.ready(markerId);
  assert.equal(marker.platform.request(markerId).checks.structure, 'failure');
  marker.act('merge', { id: markerId }, 'integrator', false);
});

test('三个身份、别名推送与快捷远程提交均不能绕过保护；无变化 push 可以更新上游配置', () => {
  const f = fixture();
  const peers = ['remote', 'integrator'].map(actor => new RemoteWorkspace('main', f.sim.state.remote.commits.C2, f.sim.state.remote, actor));
  f.act('protection', { enabled: true }, 'local', false);
  f.act('protection', { enabled: true });
  for (const repo of [f.sim, ...peers]) {
    const execute = command => repo === f.sim ? repo.execute(command) : repo.execute(f.sim, command);
    assert.equal(execute('git push -u origin main').ok, true);
    repo.editFile('hello.txt', '直接推送\n');
    assert.equal(execute('git add .').ok, true); assert.equal(execute('git commit -m "直接提交"').ok, true);
    const before = f.sim.snapshot(), local = repo === f.sim ? null : structuredClone(repo);
    assert.equal(execute('git push').ok, false);
    assert.deepEqual(f.sim.snapshot(), before);
    if (local) assert.deepEqual(structuredClone(repo), local);
  }
  const before = f.sim.snapshot(); assert.equal(f.sim.simulateRemote('dev').ok, false); assert.deepEqual(f.sim.snapshot(), before);
  const alias = fixture(); alias.feature();
  alias.sim.state.upstreams['feature-order'] = 'dev';
  alias.act('protection', { enabled: true });
  const aliased = alias.sim.snapshot();
  assert.equal(alias.sim.execute('git push').ok, false);
  assert.deepEqual(alias.sim.snapshot(), aliased, '保护按实际推送目标判断，功能分支名称不能绕过');
});

test('合并负责人也不能自批自己的 PR，但其他身份批准后可由负责人合并', () => {
  const f = fixture(); f.feature();
  f.act('create', { source: 'feature-order', target: 'dev', title: '负责人开发的功能' }, 'integrator');
  const id = f.platform.data.requests.at(-1).id;
  f.act('review', { id, decision: 'approve' }, 'integrator', false);
  f.ready(id); f.act('merge', { id }, 'local', false); f.act('merge', { id });
});

test('关闭、重开、元数据编辑、合并后安全清理来源；不删除其他 PR 依赖或新增提交', () => {
  const f = fixture(); f.feature(); const id = f.create();
  f.act('close', { id }, 'remote', false);
  f.act('edit', { id, title: '新标题', body: '新说明' }, 'local');
  f.act('close', { id }, 'local');
  f.act('review', { id, decision: 'approve' }, 'remote', false);
  f.act('reopen', { id }, 'local');
  f.ready(id); f.act('merge', { id });
  f.sim.state.remote.branches.dependent = f.sim.state.remote.branches.dev;
  f.act('create', { source: 'dependent', target: 'feature-order', title: '依赖原功能分支的 PR' }, 'remote');
  const dependent = f.platform.data.requests.at(-1).id, blocked = f.sim.snapshot();
  f.act('delete-source', { id }, 'integrator', false);
  assert.deepEqual(f.sim.snapshot(), blocked);
  f.act('close', { id: dependent }, 'remote');
  const before = f.sim.snapshot();
  f.sim.state.remote.branches['feature-order'] = f.sim.state.remote.branches.dev;
  f.act('delete-source', { id }, 'integrator', false);
  f.sim.state = before;
  f.act('delete-source', { id });
  assert.equal(Object.hasOwn(f.sim.state.remote.branches, 'feature-order'), false);
  assert.equal(Object.hasOwn(f.sim.state.branches, 'feature-order'), true);
});

test('并行 PR 合并后使其他 PR 的检查过期，旧结果与旧合并按钮不能越过最新目标', () => {
  const f = fixture(); f.feature(); const first = f.create(); f.ready(first);
  f.feature('feature-cart', 'cart.txt', '购物车\n'); const second = f.create('feature-cart'); f.ready(second);
  const request = f.platform.request(second), token = request.checks.token, version = { head: request.head, base: request.base };
  f.act('merge', { id: first });
  assert.equal(f.platform.request(second).checks, null);
  f.act('check-result', { id: second, token, outcome: 'success', report: '旧目标结果' }, 'integrator', false);
  f.act('merge', { id: second, version }, 'integrator', false);
  f.run('git fetch'); f.run('git merge origin/dev'); f.run('git push'); f.platform.sync(); f.ready(second);
  const before = f.sim.snapshot();
  f.act('merge', { id: second, strategy: 'rebase' }, 'integrator', false);
  assert.deepEqual(f.sim.snapshot(), before, '不支持重放合并提交时不能创建部分结果');
  f.act('merge', { id: second, strategy: 'squash' });
  const tree = f.sim.state.remote.commits[f.sim.state.remote.branches.dev].tree;
  assert.equal(tree['order.txt'], '订单功能\n'); assert.equal(tree['cart.txt'], '购物车\n');
});

for (const operation of ['merge', 'rebase', 'cherry-pick']) test(operation + ' --abort 不回退冲突期间的平台审核和保护设置', () => {
  const f = fixture(); f.feature('feature-order', 'hello.txt', '订单问候\n'); const id = f.create();
  f.sim.simulateRemote('dev');
  f.sim.state.remote.commits[f.sim.state.remote.branches.dev].tree['hello.txt'] = '另一种问候\n';
  f.platform.sync(); f.run('git fetch');
  assert.equal(f.run('git ' + operation + ' origin/dev').conflict, true);
  f.act('protection', { enabled: true });
  f.act('review', { id, decision: 'changes', body: '请解决问候冲突' }, 'remote');
  f.act('comment', { id, body: '保留双方信息', thread: true }, 'remote');
  const platform = structuredClone(f.platform.data), remote = structuredClone(f.sim.state.remote);
  f.run('git ' + operation + ' --abort');
  assert.deepEqual(f.platform.data, platform);
  assert.deepEqual(f.sim.state.remote, remote);
  assert.equal(f.sim.state.pending, null);
});

test('PR 数据随完整快照恢复；新平台合并不能复用已过期检查或残留批准', () => {
  const f = fixture(); f.feature(); const id = f.create(); f.ready(id);
  f.act('protection', { enabled: true });
  const before = f.sim.snapshot();
  f.act('merge', { id });
  f.sim.state = before;
  assert.equal(f.platform.request(id).status, 'open');
  assert.equal(f.platform.data.protected, true);
  assert.equal(f.platform.eligibility(f.platform.request(id), 'integrator').canMerge, true);
  f.act('merge', { id });
  f.sim.loadScene('basic');
  assert.equal(f.platform.data.requests.length, 0); assert.equal(f.platform.data.protected, false);
});

test('发起页只读 preview 返回提交、文件、增删行数、落后与冲突状态，不改变快照或编号', () => {
  const f = fixture();
  for (const [source, target] of [['dev', 'dev'], ['missing', 'dev'], ['main', 'dev']]) {
    const before = f.sim.snapshot();
    const res = f.platform.preview(source, target);
    assert.equal(res.ok, false);
    assert.ok(res.error);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  f.feature('feature-order', 'hello.txt', '第一行\n第二行\n');
  const beforeClean = f.sim.snapshot();
  const clean = f.platform.preview('feature-order', 'dev');
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.commits.map(c => c.id), ['C3']);
  assert.deepEqual(clean.files, ['hello.txt']);
  assert.equal(clean.added, 2);
  assert.equal(clean.removed, 4);
  assert.equal(clean.behind, false);
  assert.equal(clean.conflict, null);
  assert.deepEqual(f.sim.snapshot(), beforeClean);

  f.sim.simulateRemote('dev');
  f.sim.state.remote.commits[f.sim.state.remote.branches.dev].tree['hello.txt'] = '远程冲突修改\n';
  const beforeConflict = f.sim.snapshot();
  const conflicted = f.platform.preview('feature-order', 'dev');
  assert.equal(conflicted.ok, true);
  assert.equal(conflicted.behind, true);
  assert.match(conflicted.conflict, /冲突/);
  assert.deepEqual(f.sim.snapshot(), beforeConflict);

  f.create();
  const duplicate = f.platform.preview('feature-order', 'dev');
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error, /已有开放合并请求 !1/);
});

test('审核人指派与调整：拒绝自派与非法身份（含数组强制转换），仅作者或负责人可调整并写入时间线', () => {
  const f = fixture(); f.feature();
  for (const bad of [['local'], [['local']], [['remote']], [123], [null], [{ toString: () => 'remote' }], ['nobody'], 'remote']) {
    const before = f.sim.snapshot();
    f.act('create', { title: '非法审核人', source: 'feature-order', target: 'dev', reviewers: bad }, 'local', false);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  assert.equal(f.platform.execute(['local'], 'create', { title: '非字符串身份', source: 'feature-order', target: 'dev' }).ok, false);
  assert.equal(f.platform.preview(['feature-order'], 'dev').ok, false);
  const id = f.create('feature-order', { reviewers: ['integrator', 'remote', 'integrator'] });
  assert.deepEqual(f.platform.request(id).reviewers, ['integrator', 'remote']);
  f.act('reviewers', { id, reviewers: ['integrator'] }, 'remote', false);
  for (const bad of [['local'], [['local']], [['remote']]]) {
    f.act('reviewers', { id, reviewers: bad }, 'integrator', false);
  }
  f.act('reviewers', { id, reviewers: ['remote'] }, 'local');
  assert.deepEqual(f.platform.request(id).reviewers, ['remote']);
  assert.ok(f.platform.request(id).timeline.some(item => item.message.includes('更新审核人：模拟协作者')));
  const req = f.platform.request(id);
  assert.deepEqual(
    f.platform.eligibility(req, 'integrator', 'merge', f.platform.inspect(req)),
    f.platform.eligibility(req, 'integrator', 'merge')
  );
});

test('合并选项：支持自动删除远程来源分支与压缩预设，公共分支或被依赖分支安全保留', () => {
  const f = fixture(); f.feature();
  const id = f.create('feature-order', { deleteSource: true, squash: true });
  assert.equal(f.platform.request(id).deleteSource, true);
  assert.equal(f.platform.request(id).squash, true);
  f.ready(id);
  const before = f.sim.snapshot();
  const res = f.act('merge', { id, strategy: 'squash', deleteSource: true });
  assert.match(res.output, /已自动删除远程 feature-order/);
  assert.equal(Object.hasOwn(f.sim.state.remote.branches, 'feature-order'), false);
  assert.equal(Object.hasOwn(f.sim.state.branches, 'feature-order'), true);
  f.sim.state = before;
  assert.equal(Object.hasOwn(f.sim.state.remote.branches, 'feature-order'), true);

  // 被其他开放 PR 依赖时自动删分支安全跳过，不阻断合并本身
  f.create('feature-order', { target: 'main', title: '另一份使用同一分支的 PR' });
  const keepRes = f.act('merge', { id, strategy: 'merge', deleteSource: true });
  assert.doesNotMatch(keepRes.output, /已自动删除远程/);
  assert.equal(Object.hasOwn(f.sim.state.remote.branches, 'feature-order'), true);

  // 公共分支 dev -> main 永不自动删除
  const pub = fixture();
  pub.run('git switch dev'); pub.sim.editFile('release.txt', '发布说明\n');
  pub.run('git add .'); pub.run('git commit -m "准备发布"'); pub.run('git push');
  pub.act('create', { title: '发布 dev 到 main', source: 'dev', target: 'main', deleteSource: true }, 'local');
  const pubId = pub.platform.data.requests.at(-1).id;
  assert.equal(pub.platform.request(pubId).deleteSource, false);
  pub.ready(pubId);
  pub.act('merge', { id: pubId, strategy: 'merge', deleteSource: true });
  assert.equal(Object.hasOwn(pub.sim.state.remote.branches, 'dev'), true);
});

test('P1 来源回退与二次同步及目标无关推进均不误判为外部合并，真实合入后才标记已合并', () => {
  const f = fixture(); f.feature(); const id = f.create();
  const current = () => f.platform.request(id);
  f.act('comment', { id, body: '保留的历史讨论', path: 'order.txt', line: 1, thread: true }, 'remote');
  // 模拟来源强制回退到 dev 起点 C2，目标 dev 未接收 C3
  f.run('git reset --hard dev');
  f.run('git push --force-with-lease');
  f.platform.sync();
  assert.equal(current().status, 'open');
  assert.equal(current().merged, null);
  assert.equal(current().comments.length, 1);
  // 来源无待合入提交时不能批准，但仍可普通评论
  f.act('review', { id, decision: 'approve' }, 'remote', false);
  f.act('comment', { id, body: '发现分支已回退，请重新推送', thread: false }, 'remote');
  // 二次同步（等价于执行 git status 等无变更命令）不得误判为外部合并
  f.platform.sync();
  assert.equal(current().status, 'open');
  // 目标分支新增无关提交 C4 仍不得误判为已合并
  f.sim.simulateRemote('dev');
  f.platform.sync();
  assert.equal(current().status, 'open');
  assert.equal(current().merged, null);
  // 来源重新推送新提交后，再通过本地合入 dev 并推送，才应标为外部已合并并保留新提交范围
  f.sim.editFile('order.txt', '恢复订单提交\n');
  f.run('git add .'); f.run('git commit -m "恢复功能"'); f.run('git push');
  f.platform.sync();
  assert.equal(current().status, 'open');
  const resumedHead = current().head;
  f.run('git fetch'); f.run('git switch dev'); f.run('git merge --ff-only origin/dev');
  f.run('git merge --no-ff feature-order'); f.run('git push');
  f.platform.sync();
  assert.equal(current().status, 'merged');
  assert.equal(current().merged.strategy, 'external');
  assert.equal(f.platform.inspect(current()).commits.some(item => item.id === resumedHead), true);

  // 已关闭 PR 来源回退（非外部合入）重开时提示“没有尚未合入目标的提交”而非“已合入”
  const g = fixture(); g.feature(); const cid = g.create();
  g.act('close', { id: cid }, 'local');
  g.run('git reset --hard dev'); g.run('git push --force-with-lease');
  const closedState = g.platform.reopenState(g.platform.request(cid));
  assert.equal(closedState.canReopen, false);
  assert.equal(closedState.reason, 'no-commits');
  const reopenRes = g.act('reopen', { id: cid }, 'local', false);
  assert.match(reopenRes.output, /没有尚未合入目标的提交/);
  assert.doesNotMatch(reopenRes.output, /来源提交已合入目标/);
});

test('S2 缺失远程分支时禁止正式批准且 null 不计入有效批准，恢复后须重审；S1 精确校验 mergeBase 版本', () => {
  const f = fixture(); f.feature(); const id = f.create();
  const current = () => f.platform.request(id);
  const initialVersion = { head: current().head, base: current().base, mergeBase: f.platform.inspect(current()).mergeBase };
  // 精确版本校验：mergeBase 不一致时拒绝审核且回滚
  const beforeMismatch = f.sim.snapshot();
  const mismatch = f.act('review', { id, decision: 'approve', version: { ...initialVersion, mergeBase: 'C1' } }, 'remote', false);
  assert.match(mismatch.output, /版本已变化/);
  assert.deepEqual(f.sim.snapshot(), beforeMismatch);

  // 删除远程来源分支后，禁止批准与要求修改，但允许普通评论与审核评论
  f.run('git push origin --delete feature-order');
  f.platform.sync();
  assert.equal(current().head, null);
  const beforeMissing = f.sim.snapshot();
  assert.match(f.act('review', { id, decision: 'approve' }, 'remote', false).output, /不可用/);
  assert.match(f.act('review', { id, decision: 'changes', body: '分支没了' }, 'remote', false).output, /不可用/);
  assert.deepEqual(f.sim.snapshot(), beforeMissing);
  assert.equal(f.platform.eligibility(current(), 'integrator').approvals.length, 0);
  f.act('comment', { id, body: '请重新推送来源分支', thread: false }, 'remote');

  // 即使历史中人为存在空版本批准记录，eligibility 也不得将 null === null 计为有效批准
  current().reviews.push({ actor: 'remote', decision: 'approve', body: '', head: null, mergeBase: null });
  assert.equal(f.platform.eligibility(current(), 'integrator').approvals.length, 0);

  // 恢复推送后仍无有效批准，需重新批准
  f.run('git push -u origin feature-order');
  f.platform.sync();
  assert.equal(f.platform.eligibility(current(), 'integrator').approvals.length, 0);
  f.act('review', { id, decision: 'approve', version: { head: current().head, base: current().base, mergeBase: f.platform.inspect(current()).mergeBase } }, 'remote');
  assert.equal(f.platform.eligibility(current(), 'integrator').approvals.length, 1);
});

test('经办人（Assignee）默认归发起人并支持调整，拒绝非法身份，且不授予自批或越权合并', () => {
  const f = fixture(); f.feature();
  for (const bad of [['local'], [123], { toString: () => 'remote' }, 'nobody', '__proto__']) {
    const before = f.sim.snapshot();
    f.act('create', { title: '非法经办人', source: 'feature-order', target: 'dev', assignee: bad }, 'local', false);
    assert.deepEqual(f.sim.snapshot(), before);
  }
  const id = f.create();
  assert.equal(f.platform.request(id).assignee, 'local');
  // 协作者非发起人且非负责人，不能修改经办人
  f.act('assignee', { id, assignee: 'remote' }, 'remote', false);
  // 发起人可将经办人改为协作者或清空
  f.act('assignee', { id, assignee: 'remote' }, 'local');
  assert.equal(f.platform.request(id).assignee, 'remote');
  assert.ok(f.platform.request(id).timeline.some(item => item.message.includes('更新经办人：模拟协作者')));
  f.act('assignee', { id, assignee: '' }, 'integrator');
  assert.equal(f.platform.request(id).assignee, null);
  assert.ok(f.platform.request(id).timeline.some(item => item.message.includes('更新经办人：未指派')));
  // 将经办人指派给发起人或协作者，仍遵守作者禁自批、仅负责人可合并
  f.act('assignee', { id, assignee: 'remote' }, 'local');
  f.act('review', { id, decision: 'approve' }, 'local', false);
  f.ready(id);
  f.act('merge', { id }, 'remote', false);
  f.act('merge', { id }, 'integrator');
});
