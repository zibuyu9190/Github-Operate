const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Simulator, RemoteWorkspace, SCENES } = require('../simulator.js');

function run(repository, command, sim) {
  const result = sim ? repository.execute(sim, command) : repository.execute(command);
  assert.equal(result.ok, true, command + '\n' + result.output);
  return result;
}

for (const scene of Object.keys(SCENES)) test(scene + ' 预设 dev 与各自 main 同起点，保留当前分支及场景文件状态', () => {
  const sim = new Simulator(scene), state = sim.state;
  assert.equal(state.branches.dev, state.branches.main);
  assert.equal(state.remote.branches.dev, state.remote.branches.main);
  assert.equal(state.tracking.dev, state.tracking.main);
  assert.equal(state.upstreams.dev, 'dev');
  assert.equal(state.head.branch, scene === 'rebase' ? 'bugFix' : scene === 'stash' ? 'feature' : 'main');
  assert.equal(state.reflog.length, 1);
  assert.equal(state.nextId, Object.keys({ ...state.commits, ...state.remote.commits }).length);
  assert.equal(sim.isClean(), scene !== 'stash');
  for (const actor of ['remote', 'integrator']) {
    const remote = state.remote;
    const workspace = new RemoteWorkspace('main', remote.commits[remote.branches.main], remote, actor);
    assert.equal(workspace.branch, 'main');
    assert.equal(workspace.branches.dev, workspace.branches.main);
    assert.equal(workspace.upstreams.dev, 'dev');
    assert.equal(workspace.reflog.length, 0);
    const shared = sim.snapshot();
    run(workspace, 'git switch dev', sim);
    assert.equal(workspace.branch, 'dev');
    assert.equal(workspace.isClean(), true);
    assert.deepEqual(sim.snapshot(), shared);
  }
});

test('三个身份可直接在预设 dev 开发并推送，main 保持原位，其他身份必须 fetch 才能看到更新', () => {
  for (const actor of ['local', 'remote', 'integrator']) {
    const sim = new Simulator(), state = sim.state, base = state.branches.main;
    const peer = new RemoteWorkspace('main', state.remote.commits[base], state.remote, 'remote');
    const repository = actor === 'local' ? sim : new RemoteWorkspace('main', state.remote.commits[base], state.remote, actor);
    const execute = text => run(repository, text, actor === 'local' ? undefined : sim);
    execute('git switch dev');
    repository.editFile('dev.txt', actor + ' 开发内容\n');
    execute('git add dev.txt');
    execute('git commit -m "在 dev 开发"');
    execute('git push');
    const tip = state.remote.branches.dev;
    assert.notEqual(tip, base);
    assert.equal(state.branches.main, base);
    assert.equal(state.remote.branches.main, base);
    assert.equal(state.remote.commits[tip].tree['dev.txt'], actor + ' 开发内容\n');
    assert.equal(peer.tracking.dev, base);
    assert.equal(peer.branches.dev, base);
    run(peer, 'git fetch', sim);
    assert.equal(peer.tracking.dev, tip);
    assert.equal(peer.branches.dev, base);
  }
});

test('删除或移动 dev 后重置场景会恢复预设，初始分支重名仍被拒绝', () => {
  const sim = new Simulator(), base = sim.headId();
  for (const command of ['git branch dev', 'git switch -c dev', 'git checkout -b dev']) {
    const before = sim.snapshot();
    assert.equal(sim.execute(command).ok, false);
    assert.deepEqual(sim.snapshot(), before);
  }
  run(sim, 'git branch -d dev');
  sim.loadScene('basic');
  assert.equal(sim.state.branches.dev, base);
  run(sim, 'git switch dev');
  sim.editFile('dev.txt', '临时开发\n');
  run(sim, 'git add .');
  run(sim, 'git commit -m "临时开发"');
  sim.loadScene('basic');
  assert.deepEqual(sim.state.branches, { main: base, dev: base });
  assert.deepEqual(sim.state.remote.branches, { main: base, dev: base });
  assert.equal(sim.state.head.branch, 'main');
  assert.equal(sim.isClean(), true);
});

test('预设 dev 保留 main 回退前的提交，log --all 仍可从该分支查看', () => {
  const sim = new Simulator('reset'), retained = sim.headId();
  run(sim, 'git reset --hard HEAD~1');
  assert.equal(sim.state.branches.dev, retained);
  assert.match(run(sim, 'git log --all').output, new RegExp(retained + ' '));
});
