const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Simulator, RemoteWorkspace } = require('../simulator.js');
const { recommend } = require('../command-assist.js');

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

test('status 先完整显示英文，再显示同一份中文状态，简写仍只列一次路径', () => {
  const sim = new Simulator();
  const clean = status(sim);
  assert.match(clean, /^On branch main\n.*origin\/main.*ahead 0, behind 0/);
  assert.match(clean, /nothing to commit, working tree clean\n\n── 中文 ──\n\n当前分支：main/);
  assert.match(clean, /工作区干净，没有待提交的更改。$/);
  sim.editFile('修改：new file.txt', '新增\n');
  sim.editFile('hello.txt', '暂存\n');
  sim.deleteFile('README.md');
  run(sim, 'git add .');
  sim.editFile('hello.txt', '再编辑\n');
  sim.editFile('draft.txt', '');
  const parts = status(sim).split('\n\n── 中文 ──\n\n');
  assert.equal(parts.length, 2);
  const [en, zh] = parts;
  const staged = section(en, 'Changes to be committed:');
  assert.match(staged, /^  new file: 修改：new file\.txt$/m);
  assert.match(staged, /^  deleted: README\.md$/m);
  assert.match(staged, /^  modified: hello\.txt$/m);
  assert.match(section(en, 'Changes not staged for commit:'), /^  modified: hello\.txt$/m);
  assert.match(section(en, 'Untracked files:'), /^  draft\.txt$/m);
  assert.match(section(zh, stagedTitle), /^  新增：修改：new file\.txt$/m);
  assert.match(section(zh, unstagedTitle), /^  修改：hello\.txt$/m);
  assert.match(section(zh, untrackedTitle), /^  draft\.txt$/m);
  assert.doesNotMatch(en, /当前分支|使用 git|工作区干净|working tree clean/);
  assert.doesNotMatch(zh, /On branch|Changes to be committed|Untracked files/);
  for (const option of ['-s', '--short']) {
    assert.equal(run(sim, 'git status ' + option).output, 'D  README.md\n?? draft.txt\nMM hello.txt\nA  修改：new file.txt');
  }
});

test('status 的两段使用相同的跟踪引用，未设置上游时均不显示同步数量', () => {
  const sim = new Simulator();
  run(sim, 'git reset --hard HEAD~1');
  sim.editFile('hello.txt', '分叉\n');
  run(sim, 'git add .'); run(sim, 'git commit -m "分叉"');
  assert.match(status(sim), /origin\/main.*ahead 1, behind 1[\s\S]*相对 origin\/main：领先 1，落后 1/);
  run(sim, 'git switch -c topic');
  const output = status(sim);
  assert.match(output, /^On branch topic[\s\S]*当前分支：topic/);
  assert.doesNotMatch(output, /origin\/|ahead|behind|领先|落后/);
});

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

test('三个身份的文件状态、草稿预览和 status 对未跟踪文件使用相同判定', () => {
  for (const actor of ['local', 'remote', 'integrator']) {
    const sim = new Simulator(), remote = sim.state.remote;
    const repository = actor === 'local' ? sim : new RemoteWorkspace('main', remote.commits[remote.branches.main], remote, actor);
    const execute = command => actor === 'local' ? repository.execute(command) : repository.execute(sim, command);
    repository.editFile('new.txt', '');
    assert.equal(execute('git rm --cached hello.txt').ok, true);
    const before = sim.snapshot(), ownBefore = structuredClone(repository);
    const files = repository.fileStatus();
    assert.deepEqual(files.find(file => file.path === 'new.txt'),
      { path: 'new.txt', staged: false, unstaged: false, untracked: true, deleted: false, conflict: false });
    assert.deepEqual(files.find(file => file.path === 'hello.txt'),
      { path: 'hello.txt', staged: true, unstaged: false, untracked: true, deleted: false, conflict: false });
    const output = execute('git status').output;
    assert.equal(section(output, unstagedTitle), '');
    assert.match(section(output, stagedTitle), /删除：hello\.txt/);
    assert.match(section(output, untrackedTitle), /^  hello\.txt$/m);
    assert.match(section(output, untrackedTitle), /^  new\.txt$/m);
    const work = actor === 'local' ? sim.state.work : repository.work;
    const preview = repository.fileStatus({ ...work, 'hello.txt': '未保存的草稿\n' });
    assert.equal(preview.find(file => file.path === 'hello.txt').untracked, true);
    assert.equal(preview.find(file => file.path === 'hello.txt').unstaged, false);
    assert.deepEqual(sim.snapshot(), before);
    assert.deepEqual(structuredClone(repository), ownBefore);
  }
});

test('三个身份在分离 HEAD 时不会误读名为 null 的分支上游或推荐 pull', () => {
  for (const actor of ['local', 'remote', 'integrator']) {
    const sim = new Simulator(), remote = sim.state.remote;
    const repository = actor === 'local' ? sim : new RemoteWorkspace('main', remote.commits[remote.branches.main], remote, actor);
    const execute = command => actor === 'local' ? run(repository, command) : run({ execute: input => repository.execute(sim, input) }, command);
    execute('git switch -c null');
    repository.editFile('hello.txt', 'null 分支新提交\n');
    execute('git add hello.txt'); execute('git commit -m "更新 null 分支"');
    execute('git push -u origin null');
    assert.match(execute('git status').output, /相对 origin\/null：领先 0，落后 0/);
    execute('git switch --detach HEAD~1');
    const before = sim.snapshot(), ownBefore = structuredClone(repository);
    const output = execute('git status').output;
    assert.match(output, /HEAD detached at C\d+[\s\S]*分离 HEAD/);
    assert.doesNotMatch(output, /origin\/null|ahead|behind/);
    assert.match(output, /分离 HEAD/);
    assert.doesNotMatch(output, /相对 origin\/null|领先|落后/);
    const context = actor === 'local' ? { state: sim.state, files: sim.fileStatus(), scene: sim.scene } : repository.commandContext(sim);
    if (actor !== 'local') {
      assert.equal(context.upstream, null);
      assert.equal(context.actual, undefined);
      assert.equal(context.ahead, null);
      assert.equal(context.behind, null);
    }
    assert.ok(!recommend(context).some(item => /^git (?:pull|push)\b/.test(item.command)));
    assert.deepEqual(sim.snapshot(), before);
    assert.deepEqual(structuredClone(repository), ownBefore);
  }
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
    const english = { 修改: 'both modified', 本地删除: 'deleted by us', 对方删除: 'deleted by them', 新增: 'both added' }[kind];
    let output = status(sim);
    assert.ok(section(output, 'Unmerged paths:').includes('  ' + english + ': ' + path));
    assert.match(output, /Resolve and stage.*git merge --continue.*git merge --abort/);
    const file = sim.fileStatus().find(file => file.path === path);
    assert.equal(file.conflict, true);
    assert.equal(file.staged, false);
    assert.equal(file.unstaged, false);
    assert.equal(file.untracked, false);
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
    assert.match(conflicted, /Unmerged paths:[\s\S]*both modified: hello\.txt/);
    assert.match(section(conflicted, conflictTitle), /双方修改：hello\.txt/);
    assert.doesNotMatch(conflicted, /git restore/);
    if (operation === 'rebase') {
      assert.match(conflicted, /current HEAD.*commit being replayed/);
      assert.match(conflicted, /“本地”指当前 HEAD（新基点一侧）/);
    }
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
  assert.match(output, /cherry-pick is empty.*git cherry-pick --skip.*git cherry-pick --abort/);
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
  assert.match(output, /revert is empty.*git revert --abort/);
  assert.match(output, /git revert --abort/);
  assert.doesNotMatch(output, /--continue|工作区干净/);
  revert.editFile('hello.txt', '待暂存的反向结果\n');
  output = status(revert);
  assert.match(output, /检查并暂存解决结果后，使用 git revert --continue/);
  assert.doesNotMatch(output, /当前反向改动为空/);
  assert.match(section(output, unstagedTitle), /修改：hello\.txt/);
  run(revert, 'git revert --abort');
});

test('status 对 stash 冲突提示 add 与 hard reset 的影响，全部解决后恢复普通暂存提示', () => {
  const sim = new Simulator();
  sim.editFile('hello.txt', '临时改动\n');
  run(sim, 'git stash');
  sim.editFile('hello.txt', '新提交\n');
  run(sim, 'git add .'); run(sim, 'git commit -m "新提交"');
  assert.equal(run(sim, 'git stash pop').conflict, true);
  const conflicted = status(sim);
  assert.match(conflicted, /git reset --hard HEAD.*uncommitted changes.*stash entry/);
  assert.match(conflicted, /进行中：stash/);
  assert.match(section(conflicted, conflictTitle), /git add <文件>.*标记解决/);
  assert.match(conflicted, /git reset --hard HEAD/);
  assert.match(conflicted, /暂存区和已跟踪文件恢复到 HEAD/);
  assert.match(conflicted, /丢弃这些文件的未提交改动/);
  assert.match(conflicted, /原 stash 记录仍保留/);
  assert.doesNotMatch(conflicted, /--continue|--abort|git restore/);
  sim.editFile('hello.txt', '整合内容\n');
  run(sim, 'git add hello.txt');
  const resolved = status(sim);
  assert.doesNotMatch(resolved, /进行中：stash/);
  assert.match(section(resolved, stagedTitle), /git restore --staged <文件>/);
  assert.equal(sim.state.stashes.length, 1);
});

test('压缩合并冲突的中英文都提示暂存、提交和重置，不推荐普通合并的继续命令', () => {
  const sim = new Simulator('conflict');
  assert.equal(run(sim, 'git merge --squash bugFix').conflict, true);
  const output = status(sim);
  assert.match(output, /git add <file>.*git commit -m "message"[\s\S]*git reset --hard HEAD/);
  assert.match(output, /进行中：squash[\s\S]*git commit -m "说明"[\s\S]*git reset --hard HEAD/);
  assert.doesNotMatch(output, /--continue|--abort|git restore/);
});

test('三个身份按 stash 冲突提示放弃恢复时重置其他已跟踪改动，并保留原记录', () => {
  for (const actor of ['local', 'remote', 'integrator']) {
    const sim = new Simulator(), remote = sim.state.remote;
    const repository = actor === 'local' ? sim : new RemoteWorkspace('main', remote.commits[remote.branches.main], remote, actor);
    const execute = command => actor === 'local' ? run(repository, command) : run({ execute: input => repository.execute(sim, input) }, command);
    repository.editFile('hello.txt', '临时修改\n'); execute('git stash');
    repository.editFile('hello.txt', '当前提交\n');
    execute('git add .'); execute('git commit -m "更新问候"');
    assert.equal(execute('git stash pop').conflict, true);
    repository.editFile('README.md', '其他未提交修改\n');
    repository.editFile('private.txt', '无冲突的未跟踪文件\n');
    const state = actor === 'local' ? sim.state : repository.commandRepository(sim).state;
    const head = state.head.branch ? state.branches[state.head.branch] : state.head.id;
    const stashes = structuredClone(state.stashes), tree = structuredClone(state.commits[head].tree);
    assert.match(execute('git status').output, /git reset --hard HEAD/);
    execute('git reset --hard HEAD');
    const after = actor === 'local' ? sim.state : repository.commandRepository(sim).state;
    assert.equal(after.pending, null);
    assert.deepEqual(after.index, tree);
    assert.deepEqual(after.work, { ...tree, 'private.txt': '无冲突的未跟踪文件\n' });
    assert.deepEqual(after.stashes, stashes);
  }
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
