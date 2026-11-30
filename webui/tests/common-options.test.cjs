const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Simulator, RemoteWorkspace } = require('../simulator.js');
const { parse } = require('../commands.js');
const { complete, recommend, usage } = require('../command-assist.js');
const { Platform } = require('../pull-requests.js');

function run(sim, command) {
  const result = sim.execute(command);
  assert.equal(result.ok, true, command + ': ' + result.output);
  return result;
}

function commit(sim, file, text, message = file) {
  sim.editFile(file, text);
  run(sim, 'git add .');
  run(sim, 'git commit -m "' + message + '"');
  return sim.headId();
}

function rejected(sim, command) {
  const before = sim.snapshot();
  const result = sim.execute(command);
  assert.equal(result.ok, false, '预期拒绝：' + command);
  assert.deepEqual(sim.snapshot(), before, '失败后应保持完整快照：' + command);
  return result;
}

const context = sim => ({ state: sim.state, files: sim.fileStatus(), scene: sim.scene });

test('新增参数解析正确，互斥与非法写法被严格拒绝且保持仓库不变', () => {
  assert.equal(parse('git merge --ff-only origin/dev').ffOnly, true);
  assert.equal(parse('git merge origin/dev --ff-only').ffOnly, true);
  assert.equal(parse('git merge --squash feature').squash, true);
  assert.equal(parse('git merge --no-ff -m "合入订单" feature').message, '合入订单');
  assert.equal(parse('git pull --ff-only origin dev').ffOnly, true);
  assert.equal(parse('git fetch --prune origin').prune, true);
  assert.equal(parse('git fetch -p').prune, true);
  assert.equal(parse('git push --set-upstream origin feature').setUpstream, true);
  assert.equal(parse('git push origin --delete feature').deleteRemote, true);
  assert.equal(parse('git push -d origin feature').deleteRemote, true);
  assert.equal(parse('git push --force-with-lease').forceWithLease, true);
  assert.equal(parse('git branch -D feature').force, true);
  assert.equal(parse('git branch -r -vv').remotes, true);
  assert.equal(parse('git status -s').short, true);
  assert.equal(parse('git status --short').short, true);
  assert.equal(parse('git diff --staged').cached, true);
  assert.equal(parse('git log -n 3 --oneline').limit, 3);
  assert.equal(parse('git log -2 --graph').limit, 2);
  assert.equal(parse('git switch -c feat origin/dev').startPoint, 'origin/dev');
  assert.equal(parse('git checkout -b feat C1').startPoint, 'C1');
  assert.equal(parse('git add -A').mode, 'all');
  assert.equal(parse('git add --update hello.txt').mode, 'update');
  assert.equal(parse('git restore --source=HEAD~1 --staged hello.txt').source, 'HEAD~1');
  assert.equal(parse('git restore -s C0 hello.txt').source, 'C0');

  const sim = new Simulator();
  for (const command of [
    'git merge --ff-only --no-ff dev',
    'git merge --squash --no-ff dev',
    'git merge --squash --ff-only dev',
    'git merge --ff-only -m "说明" dev',
    'git merge --squash -m "说明" dev',
    'git merge -m "" dev',
    'git pull --rebase --ff-only origin main',
    'git pull --ff-only --ff-only',
    'git fetch --prune -p',
    'git fetch upstream',
    'git push --force',
    'git push -f',
    'git push --delete origin',
    'git push --delete -u origin dev',
    'git push --delete --force-with-lease origin dev',
    'git push -u --set-upstream origin dev',
    'git branch -a -r',
    'git branch -D',
    'git status -s -s',
    'git log -n 0',
    'git log -n abc',
    'git log -2 -3',
    'git add -A hello.txt',
    'git restore --source= hello.txt',
    'git restore --source HEAD~1 -s C0 hello.txt'
  ]) {
    assert.throws(() => parse(command), command);
    rejected(sim, command);
  }
});

test('merge --ff-only 与 pull --ff-only 仅在可快进时移动指针，分叉时拒绝且 pull 保留已完成的 fetch', () => {
  const sim = new Simulator();
  run(sim, 'git switch -c feature');
  const tip = commit(sim, 'order.txt', '订单\n', '订单提交');
  run(sim, 'git switch main');
  assert.match(run(sim, 'git merge --ff-only feature').output, /Fast-forward/);
  assert.equal(sim.headId(), tip);
  assert.equal(run(sim, 'git merge --ff-only feature').output, 'Already up to date.');

  // 分叉后 merge --ff-only 拒绝并保持仓库完整不变
  const diverged = new Simulator('branches');
  const fail = rejected(diverged, 'git merge --ff-only bugFix');
  assert.match(fail.output, /--ff-only/);

  // pull --ff-only：可快进时成功
  const cleanPull = new Simulator();
  const remoteRes = cleanPull.simulateRemote('main');
  assert.match(run(cleanPull, 'git pull --ff-only origin main').output, /Fast-forward/);
  assert.equal(cleanPull.headId(), remoteRes.commitId);

  // pull --ff-only：本地与远程分叉时失败，但保留已完成的 fetch
  for (const actor of ['local', 'remote']) {
    const repoSim = new Simulator();
    const peer = actor === 'remote' ? new RemoteWorkspace('main', repoSim.state.remote.commits[repoSim.state.remote.branches.main], repoSim.state.remote) : null;
    if (peer) {
      peer.editFile('local-only.txt', '协作者本地提交\n');
      assert.equal(peer.execute(repoSim, 'git add .').ok, true);
      assert.equal(peer.execute(repoSim, 'git commit -m "协作者提交"').ok, true);
    } else {
      commit(repoSim, 'local-only.txt', '本地提交\n', '本地提交');
    }
    const r = repoSim.simulateRemote('main');
    const beforeHead = peer ? peer.baseId : repoSim.headId();
    const res = peer ? peer.execute(repoSim, 'git pull --ff-only') : repoSim.execute('git pull --ff-only');
    assert.equal(res.ok, false);
    assert.equal(res.fetchCompleted, true);
    assert.match(res.output, /--ff-only/);
    assert.equal(peer ? peer.baseId : repoSim.headId(), beforeHead);
    assert.equal(peer ? peer.tracking.main : repoSim.state.tracking.main, r.commitId);
  }
});

test('merge --squash 把改动压入暂存区生成单亲提交，支持冲突解决与 hard reset 放弃', () => {
  const sim = new Simulator();
  const base = sim.headId();
  run(sim, 'git switch -c feature');
  commit(sim, 'a.txt', 'one\n', '第一次');
  commit(sim, 'b.txt', 'two\n', '第二次');
  run(sim, 'git switch main');
  assert.match(run(sim, 'git merge --squash feature').output, /压缩合并/);
  assert.equal(sim.headId(), base);
  assert.equal(sim.state.index['a.txt'], 'one\n');
  assert.equal(sim.state.index['b.txt'], 'two\n');
  assert.equal(sim.state.pending, null);
  run(sim, 'git commit -m "压缩合入 feature"');
  assert.deepEqual(sim.state.commits[sim.headId()].parents, [base]);

  // 冲突场景：解决后 add 清除 pending 并生成单亲提交
  const conflict = new Simulator('conflict');
  const start = conflict.headId();
  assert.equal(run(conflict, 'git merge --squash bugFix').conflict, true);
  assert.equal(conflict.state.pending.type, 'squash');
  rejected(conflict, 'git merge --continue');
  rejected(conflict, 'git merge --abort');
  assert.ok(recommend(context(conflict)).some(item => item.command === 'git reset --hard HEAD'));
  conflict.editFile('hello.txt', '压缩冲突已解决\n');
  run(conflict, 'git add hello.txt');
  assert.equal(conflict.state.pending, null);
  run(conflict, 'git commit -m "完成压缩合并"');
  assert.deepEqual(conflict.state.commits[conflict.headId()].parents, [start]);

  // 冲突场景下用 reset --hard HEAD 放弃
  const aborted = new Simulator('conflict');
  const before = aborted.headTree();
  assert.equal(run(aborted, 'git merge --squash bugFix').conflict, true);
  run(aborted, 'git reset --hard HEAD');
  assert.equal(aborted.state.pending, null);
  assert.deepEqual(aborted.state.work, before);
});

test('merge -m 自定义合并说明在无冲突与冲突继续后均生效', () => {
  const sim = new Simulator();
  run(sim, 'git switch -c feature');
  commit(sim, 'order.txt', '订单\n', '订单');
  run(sim, 'git switch main');
  run(sim, 'git merge --no-ff -m "合入订单模块" feature');
  assert.equal(sim.state.commits[sim.headId()].message, '合入订单模块');
  assert.equal(sim.state.commits[sim.headId()].parents.length, 2);

  const conflict = new Simulator('conflict');
  assert.equal(run(conflict, 'git merge -m "解决后合入 bugFix" bugFix').conflict, true);
  conflict.editFile('hello.txt', '合并结果\n');
  run(conflict, 'git add hello.txt');
  run(conflict, 'git merge --continue');
  assert.equal(conflict.state.commits[conflict.headId()].message, '解决后合入 bugFix');
});

test('branch -D 强删未合入分支但保护当前分支；branch -r 仅列远程跟踪分支', () => {
  const sim = new Simulator('branches');
  const fail = rejected(sim, 'git branch -d bugFix');
  assert.match(fail.output, /branch -D/);
  rejected(sim, 'git branch -D main');
  run(sim, 'git branch -D bugFix');
  assert.equal(Object.hasOwn(sim.state.branches, 'bugFix'), false);

  const rOut = run(sim, 'git branch -r').output;
  assert.match(rOut, /origin\/main/);
  assert.match(rOut, /origin\/dev/);
  assert.doesNotMatch(rOut, /\* main/);
  assert.match(run(sim, 'git branch -r -vv').output, /origin\/main → C\d+ /);
});

test('push origin --delete、fetch --prune 与 PR 平台及分支保护联动', () => {
  const sim = new Simulator();
  const platform = new Platform(sim);
  const peer = new RemoteWorkspace('main', sim.state.remote.commits[sim.state.remote.branches.main], sim.state.remote);

  run(sim, 'git switch -c feature-clean');
  commit(sim, 'clean.txt', '清理测试\n', '清理提交');
  run(sim, 'git push -u origin feature-clean');
  assert.equal(peer.execute(sim, 'git fetch origin').ok, true);
  assert.ok(peer.tracking['feature-clean']);

  // 创建 PR 后删除远程分支，platform.sync() 应检测到来源分支已删除
  platform.execute('local', 'create', { source: 'feature-clean', target: 'dev', title: '清理 PR' });
  run(sim, 'git push origin --delete feature-clean');
  platform.sync();
  assert.equal(Object.hasOwn(sim.state.remote.branches, 'feature-clean'), false);
  assert.equal(Object.hasOwn(sim.state.tracking, 'feature-clean'), false);
  assert.equal(Object.hasOwn(sim.state.branches, 'feature-clean'), true);
  assert.equal(platform.request(1).head, null);

  // 协作者普通 fetch 保留过期跟踪引用，fetch --prune / -p 清理过期引用且不删本地分支
  assert.equal(peer.execute(sim, 'git fetch origin').ok, true);
  assert.ok(peer.tracking['feature-clean']);
  const pruned = peer.execute(sim, 'git fetch --prune origin');
  assert.equal(pruned.ok, true);
  assert.match(pruned.output, /已清理过期跟踪引用.*origin\/feature-clean/);
  assert.equal(Object.hasOwn(peer.tracking, 'feature-clean'), false);

  // 开启分支保护后禁止命令行删除受保护的 main/dev
  platform.execute('integrator', 'protection', { enabled: true });
  rejected(sim, 'git push origin --delete dev');
  rejected(sim, 'git push origin -d main');
  assert.ok(Object.hasOwn(sim.state.remote.branches, 'dev'));
  assert.ok(Object.hasOwn(sim.state.remote.branches, 'main'));
});

test('push --force-with-lease 支持变基/修订后安全覆写，检测 stale info 并遵守分支保护与 PR 重审规则', () => {
  const sim = new Simulator();
  const platform = new Platform(sim);
  const peer = new RemoteWorkspace('main', sim.state.remote.commits[sim.state.remote.branches.main], sim.state.remote);

  run(sim, 'git switch -c feature-lease');
  const original = commit(sim, 'lease.txt', '初版\n', '初版');
  run(sim, 'git push --set-upstream origin feature-lease');
  assert.equal(sim.state.upstreams['feature-lease'], 'feature-lease');

  // 发起 PR 并获得批准
  platform.execute('local', 'create', { source: 'feature-lease', target: 'dev', title: '变基测试' });
  platform.execute('integrator', 'review', { id: 1, decision: 'approve', body: '初审通过' });

  // 本地 amend 改写已推送提交：普通 push 拒绝，--force-with-lease 成功并使 PR 旧批准作废
  sim.editFile('lease.txt', '修订版\n');
  run(sim, 'git add lease.txt');
  run(sim, 'git commit --amend -m "修订后"');
  const amended = sim.headId();
  assert.notEqual(amended, original);
  rejected(sim, 'git push');
  assert.match(run(sim, 'git push --force-with-lease').output, /--force-with-lease 强制更新/);
  platform.sync();
  assert.equal(sim.state.remote.branches['feature-lease'], amended);
  assert.equal(platform.request(1).head, amended);
  assert.equal(platform.request(1).reviews[0].dismissed, true);

  // 协作者在远程推进该分支后，本地未 fetch 直接 --force-with-lease 应因 stale info 被拒绝
  assert.equal(peer.execute(sim, 'git fetch origin').ok, true);
  assert.equal(peer.execute(sim, 'git switch feature-lease').ok, true);
  peer.editFile('peer-extra.txt', '协作者补充\n');
  assert.equal(peer.execute(sim, 'git add .').ok, true);
  assert.equal(peer.execute(sim, 'git commit -m "协作者新提交"').ok, true);
  assert.equal(peer.execute(sim, 'git push').ok, true);
  sim.editFile('lease.txt', '本地又修订\n');
  run(sim, 'git add lease.txt');
  run(sim, 'git commit --amend -m "再次修订"');
  const staleFail = rejected(sim, 'git push --force-with-lease');
  assert.match(staleFail.output, /stale info/);

  // 分支保护开启时，--force-with-lease 不能绕过保护覆写 dev/main
  platform.execute('integrator', 'protection', { enabled: true });
  run(sim, 'git switch dev');
  commit(sim, 'illegal.txt', '非法直推\n', '误提交');
  rejected(sim, 'git push --force-with-lease');
});

test('status -s、diff --staged、log -n、add -A/-u、switch -c 起点与 restore --source 行为准确', () => {
  const sim = new Simulator();
  assert.equal(run(sim, 'git status -s').output, '（工作区干净，无变更）');

  // add -u 只更新已跟踪文件，忽略未跟踪与 rm --cached 文件；add -A 暂存全部
  sim.editFile('hello.txt', '已跟踪修改\n');
  sim.editFile('new.txt', '未跟踪新文件\n');
  run(sim, 'git rm --cached README.md');
  run(sim, 'git add -u');
  assert.equal(sim.state.index['hello.txt'], '已跟踪修改\n');
  assert.equal(sim.state.index['new.txt'], undefined);
  assert.equal(sim.state.index['README.md'], undefined);
  const shortOut = run(sim, 'git status -s').output;
  assert.match(shortOut, /^D  README\.md$/m);
  assert.match(shortOut, /^\?\? README\.md$/m);
  assert.match(shortOut, /^M  hello\.txt$/m);
  assert.match(shortOut, /^\?\? new\.txt$/m);
  assert.equal(run(sim, 'git diff --staged').output, run(sim, 'git diff --cached').output);
  run(sim, 'git add -A');
  assert.equal(sim.state.index['new.txt'], '未跟踪新文件\n');
  assert.equal(sim.state.index['README.md'], sim.state.work['README.md']);
  run(sim, 'git commit -m "批量提交"');

  // log -n / -<N>
  assert.equal(run(sim, 'git log -n 2 --oneline').output.split('\n').length, 2);
  assert.equal(run(sim, 'git log -1 --oneline').output.split('\n').length, 1);

  // switch -c <新分支> <起点> 与 checkout -b <新分支> <起点>
  run(sim, 'git switch -c from-c0 C0');
  assert.equal(sim.headId(), 'C0');
  assert.equal(sim.state.work['new.txt'], undefined);
  assert.equal(sim.state.upstreams['from-c0'], undefined);
  run(sim, 'git checkout -b from-origin-dev origin/dev');
  assert.equal(sim.headId(), sim.state.tracking.dev);
  assert.equal(sim.state.upstreams['from-origin-dev'], undefined);

  // restore --source=<引用> 工作区与暂存区单文件及整目录恢复
  run(sim, 'git switch main');
  const c0Hello = sim.state.commits.C0.tree['hello.txt'];
  run(sim, 'git restore --source=C0 hello.txt');
  assert.equal(sim.state.work['hello.txt'], c0Hello);
  assert.equal(sim.state.index['hello.txt'], '已跟踪修改\n');
  run(sim, 'git restore -s C0 --staged hello.txt');
  assert.equal(sim.state.index['hello.txt'], c0Hello);
  sim.editFile('keep-untracked.txt', '保留\n');
  run(sim, 'git restore --source=C0 .');
  assert.equal(sim.state.work['new.txt'], undefined);
  assert.equal(sim.state.work['keep-untracked.txt'], '保留\n');
});

test('新增参数的自动补全与受保护删除提示完整准确', () => {
  const sim = new Simulator();
  const choices = input => complete(input, input.length, context(sim));
  assert.ok(choices('git merge --').some(x => x.label === '--ff-only'));
  assert.ok(choices('git merge --').some(x => x.label === '--squash'));
  assert.ok(choices('git pull --').some(x => x.label === '--ff-only'));
  assert.ok(choices('git fetch --').some(x => x.label === '--prune'));
  assert.ok(choices('git push --').some(x => x.label === '--force-with-lease'));
  assert.ok(choices('git push --').some(x => x.label === '--delete'));
  assert.ok(choices('git push --').some(x => x.label === '--set-upstream'));
  assert.ok(choices('git push origin --delete ').some(x => x.label === 'main'));
  assert.ok(choices('git branch -').some(x => x.label === '-D'));
  assert.ok(choices('git branch -').some(x => x.label === '-r'));
  assert.ok(choices('git status -').some(x => x.label === '-s'));
  assert.ok(choices('git diff --').some(x => x.label === '--staged'));
  assert.ok(choices('git log -').some(x => x.label === '-n'));
  assert.ok(choices('git add -').some(x => x.label === '-u'));
  assert.ok(choices('git add -').some(x => x.label === '-A'));
  assert.ok(choices('git switch -c feat ').some(x => x.label === 'origin/dev'));
  const srcPrefix = choices('git restore --so')[0];
  assert.equal(srcPrefix.value, 'git restore --source=');
  assert.ok(choices('git restore --source=H').some(x => x.label === '--source=HEAD~1'));

  sim.state.pullRequests = { protected: true };
  assert.match(usage('git push origin --delete dev', context(sim)), /不能删除受保护/);
});
