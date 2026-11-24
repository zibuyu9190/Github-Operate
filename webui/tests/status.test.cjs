const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Simulator, RemoteWorkspace } = require('../simulator.js');

function run(repository, command) {
  const result = repository.execute(command);
  assert.equal(result.ok, true, command + ': ' + result.output);
  return result;
}

/** 每次 status 都核对完整快照，避免查看状态时保存草稿、更新引用或推进操作。 */
function status(repository) {
  const before = repository.snapshot();
  const result = run(repository, 'git status');
  assert.deepEqual(repository.snapshot(), before);
  return result.output;
}

/** 按展示标题提取分区，核对同一路径在不同区域中的独立状态。 */
function section(output, title) {
  return output.split('\n\n').find(block => block.startsWith(title)) || '';
}

const stagedTitle = '待提交的更改（已暂存，尚未 commit）：';
const unstagedTitle = '尚未暂存的更改（工作区相对暂存区）：';
const untrackedTitle = '未跟踪的文件（尚未 add）：';
const conflictTitle = '未合并的路径（冲突待解决）：';

test('status 显示新增、修改和删除的暂存类型，并说明取消暂存不会丢弃工作区内容', () => {
  const sim = new Simulator();
  sim.editFile('新 file.txt', '');
  sim.editFile('hello.txt', '已暂存的新内容\n');
  sim.deleteFile('README.md');
  run(sim, 'git add .');

  const output = status(sim), staged = section(output, stagedTitle);
  assert.match(staged, /^  新增：新 file\.txt$/m);
  assert.match(staged, /^  修改：hello\.txt$/m);
  assert.match(staged, /^  删除：README\.md$/m);
  assert.match(staged, /git restore --staged <文件>.*保留工作区内容/);
  assert.equal(section(output, unstagedTitle), '');
  assert.equal(section(output, untrackedTitle), '');
  assert.match(output, /领先 0，落后 0/);
  assert.match(output, /领先\/落后仅比较提交历史，不包含尚未提交的文件改动/);
});

test('status 同时列出 add 时的快照和 add 后的编辑，restore 两步按区域恢复', () => {
  const sim = new Simulator(), original = sim.headTree()['hello.txt'];
  sim.editFile('hello.txt', '暂存快照\n');
  run(sim, 'git add hello.txt');
  sim.editFile('hello.txt', '后续工作区编辑\n');

  let output = status(sim);
  assert.match(section(output, stagedTitle), /^  修改：hello\.txt$/m);
  assert.match(section(output, unstagedTitle), /^  修改：hello\.txt$/m);
  assert.match(section(output, unstagedTitle), /git restore <文件>.*丢弃未暂存修改/);

  run(sim, 'git restore --staged hello.txt');
  output = status(sim);
  assert.equal(section(output, stagedTitle), '');
  assert.match(section(output, unstagedTitle), /^  修改：hello\.txt$/m);
  assert.equal(sim.state.work['hello.txt'], '后续工作区编辑\n');
  run(sim, 'git restore hello.txt');
  assert.equal(sim.state.work['hello.txt'], original);
  assert.match(status(sim), /工作区干净，没有待提交的更改/);
});

test('status 区分未暂存删除、新文件取消暂存、暂存后又删除的新文件', () => {
  const sim = new Simulator();
  sim.deleteFile('hello.txt');
  sim.editFile('draft.txt', '未跟踪草稿\n');
  run(sim, 'git add draft.txt');
  sim.deleteFile('draft.txt');

  let output = status(sim);
  assert.match(section(output, stagedTitle), /^  新增：draft\.txt$/m);
  assert.match(section(output, unstagedTitle), /^  删除：draft\.txt$/m);
  assert.match(section(output, unstagedTitle), /^  删除：hello\.txt$/m);

  run(sim, 'git restore draft.txt');
  run(sim, 'git restore --staged draft.txt');
  output = status(sim);
  assert.equal(section(output, stagedTitle), '');
  assert.match(section(output, untrackedTitle), /^  draft\.txt$/m);
  assert.doesNotMatch(section(output, unstagedTitle), /draft\.txt/);
  assert.doesNotMatch(section(output, untrackedTitle), /git restore/);
  assert.doesNotMatch(output, /工作区干净/);
});

test('status 将 rm --cached 后仍在工作区的路径同时列为暂存删除和未跟踪文件', () => {
  const sim = new Simulator(), original = sim.state.work['hello.txt'];
  run(sim, 'git rm --cached hello.txt');
  const output = status(sim);
  assert.match(section(output, stagedTitle), /^  删除：hello\.txt$/m);
  assert.match(section(output, untrackedTitle), /^  hello\.txt$/m);
  assert.equal(section(output, unstagedTitle), '');
  assert.equal(sim.state.work['hello.txt'], original);
});

test('status 按原始冲突种类展示路径，删除工作区文件不会让未解决冲突消失', () => {
  for (const kind of ['修改', '本地删除', '对方删除', '新增']) {
    const sim = new Simulator();
    run(sim, 'git branch other');
    if (kind === '本地删除') sim.deleteFile('hello.txt');
    else sim.editFile(kind === '新增' ? 'new.txt' : 'hello.txt', '本地内容\n');
    run(sim, 'git add .'); run(sim, 'git commit -m "本地提交"');
    run(sim, 'git switch other');
    if (kind === '对方删除') sim.deleteFile('hello.txt');
    else sim.editFile(kind === '新增' ? 'new.txt' : 'hello.txt', '对方内容\n');
    run(sim, 'git add .'); run(sim, 'git commit -m "对方提交"');
    run(sim, 'git switch main');
    assert.equal(run(sim, 'git merge other').conflict, true);

    const path = kind === '新增' ? 'new.txt' : 'hello.txt';
    const label = { 修改: '双方修改', 本地删除: '本地删除、对方修改', 对方删除: '本地修改、对方删除', 新增: '双方新增' }[kind];
    let output = status(sim);
    assert.ok(section(output, conflictTitle).includes('  ' + label + '：' + path));
    assert.equal(section(output, stagedTitle), '');
    assert.equal(section(output, unstagedTitle), '');
    assert.match(output, /git add <文件>.*标记解决/);

    sim.deleteFile(path);
    assert.ok(section(status(sim), conflictTitle).includes(path));
    run(sim, 'git add ' + path);
    output = status(sim);
    assert.equal(section(output, conflictTitle), '');
    assert.match(output, /git merge --continue/);
    assert.doesNotMatch(output, /git restore --staged|工作区干净/);
  }
});

test('status 仅有未跟踪文件时不提示工作区干净，分离 HEAD 仍可查看状态', () => {
  const sim = new Simulator();
  run(sim, 'git switch --detach HEAD');
  assert.match(status(sim), /当前分支：分离 HEAD：C2[\s\S]*工作区干净/);
  sim.editFile('new.txt', '');
  const output = status(sim);
  assert.match(section(output, untrackedTitle), /^  new\.txt$/m);
  assert.doesNotMatch(output, /工作区干净/);
  assert.equal(section(output, stagedTitle), '');
  assert.equal(section(output, unstagedTitle), '');
});

test('status 在 rebase 和 cherry-pick 冲突解决后提示继续，不推荐处理中禁止的 restore', () => {
  for (const operation of ['rebase', 'cherry-pick']) {
    const sim = new Simulator();
    run(sim, 'git branch other');
    sim.editFile('hello.txt', '主分支内容\n');
    run(sim, 'git add .'); run(sim, 'git commit -m "主分支修改"');
    run(sim, 'git switch other');
    sim.editFile('hello.txt', '功能分支内容\n');
    run(sim, 'git add .'); run(sim, 'git commit -m "功能分支修改"');
    run(sim, 'git switch main');
    assert.equal(run(sim, 'git ' + operation + ' other').conflict, true);
    const conflicted = status(sim);
    assert.match(section(conflicted, conflictTitle), /双方修改：hello\.txt/);
    assert.doesNotMatch(conflicted, /git restore/);
    if (operation === 'rebase') assert.match(conflicted, /“本地”指当前 HEAD（新基点一侧）/);
    sim.editFile('hello.txt', '整合后的内容\n');
    run(sim, 'git add hello.txt');
    const resolved = status(sim);
    assert.ok(resolved.includes('git ' + operation + ' --continue'));
    assert.match(section(resolved, stagedTitle), /^  修改：hello\.txt$/m);
    assert.doesNotMatch(resolved, /git restore|工作区干净/);
    run(sim, 'git ' + operation + ' --continue');
    assert.match(status(sim), /工作区干净/);
  }
});

test('status 对空 cherry-pick 和空 revert 给出可执行的处理方式，保留进行中状态', () => {
  const pick = new Simulator();
  assert.equal(run(pick, 'git cherry-pick HEAD').paused, true);
  let output = status(pick);
  assert.match(output, /git cherry-pick --skip/);
  assert.match(output, /git cherry-pick --abort/);
  assert.doesNotMatch(output, /--continue|工作区干净/);
  pick.editFile('hello.txt', '待暂存的摘取结果\n');
  output = status(pick);
  assert.match(output, /检查并暂存解决结果后，使用 git cherry-pick --continue/);
  assert.doesNotMatch(output, /当前摘取改动为空|--skip/);
  assert.match(section(output, unstagedTitle), /修改：hello\.txt/);
  run(pick, 'git cherry-pick --skip');

  const revert = new Simulator();
  revert.editFile('hello.txt', '第一次修改\n');
  run(revert, 'git add .'); run(revert, 'git commit -m "第一次修改"');
  const target = revert.headId();
  revert.editFile('hello.txt', '第二次修改\n');
  run(revert, 'git add .'); run(revert, 'git commit -m "第二次修改"');
  assert.equal(run(revert, 'git revert ' + target).conflict, true);
  revert.editFile('hello.txt', revert.headTree()['hello.txt']);
  run(revert, 'git add hello.txt');
  output = status(revert);
  assert.match(output, /git revert --abort/);
  assert.doesNotMatch(output, /--continue|工作区干净/);
  revert.editFile('hello.txt', '待暂存的反向结果\n');
  output = status(revert);
  assert.match(output, /检查并暂存解决结果后，使用 git revert --continue/);
  assert.doesNotMatch(output, /当前反向改动为空/);
  assert.match(section(output, unstagedTitle), /修改：hello\.txt/);
  run(revert, 'git revert --abort');
});

test('status 对 stash 冲突仅提示 add，全部解决后恢复普通暂存提示', () => {
  const sim = new Simulator();
  sim.editFile('hello.txt', '临时改动\n');
  run(sim, 'git stash');
  sim.editFile('hello.txt', '新提交\n');
  run(sim, 'git add .'); run(sim, 'git commit -m "新提交"');
  assert.equal(run(sim, 'git stash pop').conflict, true);
  const conflicted = status(sim);
  assert.match(conflicted, /进行中：stash/);
  assert.match(section(conflicted, conflictTitle), /git add <文件>.*标记解决/);
  assert.doesNotMatch(conflicted, /--continue|--abort|git restore/);
  sim.editFile('hello.txt', '整合内容\n');
  run(sim, 'git add hello.txt');
  const resolved = status(sim);
  assert.doesNotMatch(resolved, /进行中：stash/);
  assert.match(section(resolved, stagedTitle), /git restore --staged <文件>/);
  assert.equal(sim.state.stashes.length, 1);
});

test('三个身份共用 status 分区，不读取其他身份的草稿或更新共享远程', () => {
  for (const actor of ['remote', 'integrator']) {
    const sim = new Simulator(), remote = sim.state.remote;
    const workspace = new RemoteWorkspace('main', remote.commits[remote.branches.main], remote, actor);
    sim.editFile('local-only.txt', '我的草稿\n');
    workspace.editFile('hello.txt', '辅助身份暂存\n');
    assert.equal(workspace.execute(sim, 'git add hello.txt').ok, true);
    workspace.editFile('hello.txt', '辅助身份后续编辑\n');
    const before = sim.snapshot(), ownBefore = structuredClone(workspace);
    const result = workspace.execute(sim, 'git status');
    assert.equal(result.ok, true);
    assert.match(section(result.output, stagedTitle), /^  修改：hello\.txt$/m);
    assert.match(section(result.output, unstagedTitle), /^  修改：hello\.txt$/m);
    assert.doesNotMatch(result.output, /local-only/);
    assert.deepEqual(sim.snapshot(), before);
    assert.deepEqual(structuredClone(workspace), ownBefore);
  }
});
