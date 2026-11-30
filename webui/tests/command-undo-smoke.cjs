const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { pathToFileURL } = require('node:url');

const project = fs.realpathSync(path.resolve(__dirname, '../..'));
const scratch = path.join(project, 'target', 'webui-validation');
let browser;

before(async () => {
  // 沿用网页测试的专用目录，浏览器配置和截图均不能写入外部临时目录。
  fs.mkdirSync(scratch, { recursive: true });
  assert.equal(fs.realpathSync(scratch), scratch);
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = scratch;
  assert.ok(process.env.GIT_PLAYGROUND_CHROMIUM, '请设置 GIT_PLAYGROUND_CHROMIUM');
  browser = await require('playwright').chromium.launch({ executablePath: process.env.GIT_PLAYGROUND_CHROMIUM });
});
after(async () => browser?.close());

async function open(t, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.goto(pathToFileURL(path.join(project, 'webui', 'index.html')).href);
  // 从现有只读入口取得活动仓库，断言对象、引用及内部计数器，而非只检查图上标签。
  await page.evaluate(() => {
    const files = GitSimulator.Simulator.prototype.fileStatus;
    GitSimulator.Simulator.prototype.fileStatus = function (...args) {
      if (this.scene) window.practiceSimulator = this;
      return files.apply(this, args);
    };
    window.practiceWorkspaces = {};
    const context = GitSimulator.RemoteWorkspace.prototype.commandContext;
    GitSimulator.RemoteWorkspace.prototype.commandContext = function (sim) {
      window.practiceWorkspaces[this.actor] = this;
      return context.call(this, sim);
    };
  });
  await page.locator('#restart').click();
  return page;
}

async function command(page, text, success = true) {
  await page.locator('#command').fill(text);
  await page.locator('#command-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('.terminal-command-status').last().textContent(), success ? /成功|待解决冲突|已暂停/ : /失败/);
}

const repository = page => page.evaluate(() => {
  const actor = document.querySelector('.terminal-modes [aria-pressed="true"]').id.replace('terminal-', '');
  return actor === 'local'
    ? window.practiceSimulator.snapshot()
    : window.practiceWorkspaces[actor].commandContext(window.practiceSimulator).state;
});
const undo = page => page.locator('#undo-command').click();
const scene = (page, name) => page.locator('#scenes [data-scene="' + name + '"]').click();

test('rebase 撤销后完整恢复起点与验收，再从相同编号执行 merge', async t => {
  const page = await open(t);
  await scene(page, 'rebase');
  const before = await repository(page);
  const terminal = await page.locator('#terminal').textContent();
  const badge = await page.locator('.lesson-badge').textContent();
  await command(page, 'git rebase main');
  assert.notDeepEqual(await repository(page), before);
  assert.match(await page.locator('.lesson-badge').textContent(), /已完成/);
  await page.locator('#replay').click();
  await undo(page);
  assert.deepEqual(await repository(page), before);
  assert.equal(await page.locator('#terminal').textContent(), terminal);
  assert.equal(await page.locator('.lesson-badge').textContent(), badge);
  assert.equal(await page.locator('#command').inputValue(), 'git rebase main');
  assert.equal(await page.locator('#replay').isDisabled(), true);
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  await command(page, 'git merge main');
  const merged = await repository(page);
  const tip = merged.branches.bugFix;
  assert.equal(merged.commits[tip].order, before.nextId);
  assert.deepEqual(merged.commits[tip].parents, [before.branches.bugFix, before.branches.main]);
  assert.equal(merged.nextId, before.nextId + 1);
});

test('自动保存前的草稿、暂存区、输入和历史可连续撤销，重新执行不污染旧快照', async t => {
  const page = await open(t);
  const editor = page.locator('#file-editor'), input = page.locator('#command');
  const initial = await repository(page);
  await editor.fill('尚未保存的草稿\n');
  await command(page, 'git add hello.txt');
  const staged = await repository(page);
  await command(page, 'git commit -m "第一次"');
  await editor.fill('提交后其他编辑\n');
  await undo(page);
  assert.deepEqual(await repository(page), staged);
  assert.equal(await input.inputValue(), 'git commit -m "第一次"');
  assert.equal(await editor.inputValue(), '尚未保存的草稿\n');
  await command(page, 'git commit -m "改用另一说明"');
  await undo(page);
  assert.deepEqual(await repository(page), staged);
  await undo(page);
  assert.deepEqual(await repository(page), initial);
  assert.equal(await editor.inputValue(), '尚未保存的草稿\n');
  assert.match(await page.locator('#file-state').textContent(), /草稿未保存/);
  assert.match(await page.locator('#work-diff').textContent(), /\+尚未保存的草稿/);
  assert.equal(await page.locator('#terminal-history-copy').isDisabled(), true);
  assert.equal(await page.locator('.terminal-entry').count(), 0);
  await input.fill('待执行文本');
  await input.press('ArrowUp');
  assert.equal(await input.inputValue(), '待执行文本');
  await command(page, 'git add hello.txt');
  await command(page, 'git status');
  await undo(page);
  await input.press('ArrowUp');
  assert.equal(await input.inputValue(), 'git add hello.txt');
});

test('冲突继续命令可恢复已暂存的解决结果，再连续退回冲突前', async t => {
  const page = await open(t);
  await scene(page, 'conflict');
  const initial = await repository(page);
  await command(page, 'git merge bugFix');
  const conflicted = await repository(page);
  await page.locator('#file-editor').fill('我选择的解决结果\n');
  await command(page, 'git add hello.txt');
  const resolved = await repository(page);
  await command(page, 'git merge --continue');
  assert.equal(await page.locator('#conflict-panel').isHidden(), true);
  await undo(page);
  assert.deepEqual(await repository(page), resolved);
  assert.match(await page.locator('#conflict-title').textContent(), /已暂存解决结果/);
  await undo(page);
  assert.deepEqual(await repository(page), conflicted);
  assert.equal(await page.locator('#file-editor').inputValue(), '我选择的解决结果\n');
  assert.match(await page.locator('#file-state').textContent(), /草稿未保存/);
  await undo(page);
  assert.deepEqual(await repository(page), initial);
  assert.equal(await page.locator('#conflict-panel').isHidden(), true);
  assert.doesNotMatch(await page.locator('.lesson-badge').textContent(), /已完成/);
});

test('三个身份按全局顺序撤销跨身份提交、push、fetch，恢复其他身份草稿与终端', async t => {
  const page = await open(t);
  const editor = page.locator('#file-editor'), input = page.locator('#command');
  await editor.fill('我的未保存草稿\n');
  await input.fill('本地待输入');
  await page.locator('#terminal-integrator').click();
  await editor.fill('合并负责人未保存草稿\n');
  await input.fill('负责人待输入');
  await page.locator('#terminal-remote').click();
  await editor.fill('协作者将要发布的内容\n');
  await command(page, 'git add hello.txt');
  const staged = await repository(page);
  await command(page, 'git commit -m "跨身份提交"');
  const committed = await repository(page);
  await command(page, 'git push');
  const published = await repository(page);
  assert.notDeepEqual(published.remote, committed.remote);
  await page.locator('#terminal-integrator').click();
  // fetch 命令会自动保存当前草稿；撤销需恢复其原来的未保存状态。
  const integratorBefore = await repository(page);
  await command(page, 'git fetch origin');
  assert.equal((await repository(page)).tracking.main, published.remote.branches.main);
  await page.locator('#terminal-local').click();
  await editor.fill('fetch 后覆盖的草稿\n');
  await undo(page);
  assert.equal(await page.locator('#terminal-integrator').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await repository(page), integratorBefore);
  assert.equal(await editor.inputValue(), '合并负责人未保存草稿\n');
  assert.equal(await input.inputValue(), 'git fetch origin');
  assert.match(await page.locator('#file-state').textContent(), /草稿未保存/);
  await undo(page);
  assert.equal(await page.locator('#terminal-remote').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await repository(page), committed);
  await undo(page);
  assert.deepEqual(await repository(page), staged);
  assert.equal(await input.inputValue(), 'git commit -m "跨身份提交"');
  assert.equal(await page.locator('#terminal-history-copy').textContent(), '复制历史（1）');
  await page.locator('#terminal-local').click();
  assert.equal(await editor.inputValue(), '我的未保存草稿\n');
  assert.equal(await input.inputValue(), '本地待输入');
  await page.locator('#terminal-integrator').click();
  assert.equal(await editor.inputValue(), '合并负责人未保存草稿\n');
  assert.equal(await input.inputValue(), '负责人待输入');
  // 恢复原型后的工作区仍能正常执行命令。
  await command(page, 'git status');
});

test('失败和查看命令也各算一步，草稿验证失败尚未执行命令则不入栈', async t => {
  const page = await open(t);
  await scene(page, 'remote');
  const initial = await repository(page);
  await command(page, 'git pull origin missing', false);
  assert.deepEqual(await repository(page), initial);
  await undo(page);
  assert.deepEqual(await repository(page), initial);
  await command(page, 'git status');
  await command(page, 'git switch missing', false);
  await undo(page);
  assert.deepEqual(await repository(page), initial);
  assert.equal(await page.locator('#terminal-history-copy').textContent(), '复制历史（1）');
  await undo(page);
  assert.equal(await page.locator('#terminal-history-copy').isDisabled(), true);
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  await page.locator('#file-editor').fill('\0非法文本');
  await page.locator('#command').fill('git add .');
  await page.locator('#command-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#file-message').textContent(), /普通文本/);
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
});

test('pull 整合失败时撤销已完成的 fetch，不留下远程对象与跟踪引用', async t => {
  const page = await open(t);
  await command(page, 'git switch -c side');
  await page.locator('#file-editor').fill('本地侧枝的修改\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "侧枝"');
  await command(page, 'git switch main');
  await command(page, 'git merge --no-ff side');
  await page.locator('#terminal-remote').click();
  await page.locator('#file-editor').fill('协作者的新修改\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "协作者"');
  await command(page, 'git push');
  await page.locator('#terminal-local').click();
  const before = await repository(page);
  await command(page, 'git pull --rebase', false);
  const fetched = await repository(page);
  assert.notEqual(fetched.tracking.main, before.tracking.main);
  assert.equal(fetched.tracking.main, before.remote.branches.main);
  assert.match(await page.locator('#explanation').textContent(), /fetch 已完成/);
  await undo(page);
  assert.deepEqual(await repository(page), before);
  await command(page, 'git pull --no-rebase');
  assert.equal(await page.locator('#conflict-panel').isVisible(), true);
});

test('撤销 stash、标签、分支切换与删除可恢复三个身份的完整元数据和未跟踪文件', async t => {
  const page = await open(t);
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    const original = await repository(page);
    for (const text of ['git tag -a v1 -m "标签"', 'git switch -c trial', 'git rm hello.txt']) {
      await command(page, text);
      await undo(page);
      assert.deepEqual(await repository(page), original, actor + '：' + text);
    }
    await page.locator('#file-editor').fill(actor + ' 暂存版本\n');
    await command(page, 'git add hello.txt');
    await page.locator('#file-editor').fill(actor + ' 未暂存版本\n');
    await page.locator('#save-file').click();
    await page.locator('#new-file').click();
    await page.locator('#new-path').fill('extra.txt');
    await page.locator('#new-file-form').evaluate(form => form.requestSubmit());
    const before = await repository(page);
    await command(page, 'git stash push -u -m "完整快照"');
    assert.equal((await repository(page)).stashes.length, 1);
    await undo(page);
    assert.deepEqual(await repository(page), before);
    assert.equal(await page.locator('#file-select').inputValue(), 'extra.txt');
    await command(page, 'git stash push -u -m "再次保存"');
    const stashed = await repository(page);
    await command(page, 'git stash clear');
    await undo(page);
    assert.deepEqual(await repository(page), stashed);
  }
});

test('撤销分支改名后保留 Set 类型的救援验收证据，能继续完成练习', async t => {
  const page = await open(t);
  await scene(page, 'rescue');
  await page.locator('#lesson-guide summary').click();
  await page.locator('#lesson-route').selectOption('revert-reflog');
  for (const text of [
    'git revert HEAD', 'git reset --hard HEAD~2', 'git reflog', 'git branch rescue HEAD@{1}'
  ]) await command(page, text);
  const before = await repository(page);
  await command(page, 'git branch -m rescue renamed');
  await undo(page);
  assert.deepEqual(await repository(page), before);
  await command(page, 'git reset --hard rescue');
  assert.match(await page.locator('.lesson-badge').textContent(), /已完成/);
});

test('撤销空远程的首次 push 时移除新建辅助仓库，重新推送后可继续使用', async t => {
  const page = await open(t);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'GitSimulator', {
      configurable: true,
      set(api) {
        Object.defineProperty(window, 'GitSimulator', { configurable: true, writable: true, value: api });
        const load = api.Simulator.prototype.loadScene;
        api.Simulator.prototype.loadScene = function (name) {
          load.call(this, name);
          this.state.remote = { commits: {}, branches: {} };
          this.state.tracking = {};
          this.state.upstreams = {};
        };
      }
    });
  });
  await page.reload();
  await command(page, 'git push -u origin main');
  assert.equal(await page.locator('#terminal-remote').isEnabled(), true);
  await page.locator('#terminal-integrator').click();
  await page.locator('#file-editor').fill('首次 push 后的负责人草稿\n');
  await undo(page);
  for (const actor of ['remote', 'integrator']) {
    assert.equal(await page.locator('#terminal-' + actor).isDisabled(), true);
  }
  assert.equal(await page.locator('#terminal-local').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  await command(page, 'git push -u origin main');
  await page.locator('#terminal-integrator').click();
  assert.notEqual(await page.locator('#file-editor').inputValue(), '首次 push 后的负责人草稿\n');
  await command(page, 'git switch -c integration');
  assert.match(await page.locator('#head-label').textContent(), /integration/);
});

test('撤销重置恢复命令撤销栈，切换场景与刷新清空；手机下按钮和提示可见', async t => {
  const page = await open(t, { width: 320, height: 800 });
  const initial = await repository(page);
  await command(page, 'git switch -c feature');
  await page.locator('#restart').click();
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  await command(page, 'git switch -c after-reset');
  await page.locator('#undo-restart').click();
  assert.equal(await page.locator('#undo-command').isDisabled(), false);
  assert.equal(await page.locator('#command-undo-info, .command-undo-hint').count(), 0);
  await undo(page);
  assert.deepEqual(await repository(page), initial);
  await command(page, 'git status');
  await scene(page, 'branches');
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  await command(page, 'git status');
  await page.reload();
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  const button = await page.locator('#undo-command').boundingBox();
  assert.ok(button.x >= 0 && button.x + button.width <= 320);
  await page.locator('#undo-command').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(scratch, 'command-undo-mobile.png') });
});

test('只保留最近一百条命令，长命令按纯文本换行且撤销历史复制不含撤销项', async t => {
  const page = await open(t);
  await command(page, 'git branch retained');
  // 连续提交表单覆盖保留上限，避免 UI 点击等待主导测试时长。
  await page.evaluate(() => {
    for (let i = 0; i < 101; i++) {
      document.getElementById('command').value = 'git status';
      document.getElementById('command-form').requestSubmit();
    }
  });
  await page.evaluate(() => { for (let i = 0; i < 100; i++) document.getElementById('undo-command').click(); });
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  assert.equal(await page.locator('.terminal-entry').count(), 2);
  assert.equal(await page.locator('#terminal-history-copy').textContent(), '复制历史（2）');
  assert.ok((await repository(page)).branches.retained);
  const long = 'git commit -m "<script>' + '很长的中文说明'.repeat(15) + '</script>"';
  await command(page, long, false);
  assert.equal(await page.locator('.command-panel script').count(), 0);
  await page.locator('.command-undo').screenshot({ path: path.join(scratch, 'command-undo-desktop.png') });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      async writeText(text) { window.copiedUndoHistory = text; }
    } });
  });
  await undo(page);
  await page.locator('#terminal-history-copy').click();
  await page.waitForFunction(() => Boolean(window.copiedUndoHistory));
  assert.doesNotMatch(await page.evaluate(() => window.copiedUndoHistory), /<script>/);
});

test('键盘连续撤销保留按钮焦点且不误弹补全，切换参考方案后撤销保留所选方案', async t => {
  const page = await open(t, { width: 1366, height: 768 });
  const initial = await repository(page);
  const layout = await page.evaluate(() => {
    const panel = document.querySelector('.command-panel');
    const undo = document.getElementById('undo-command').getBoundingClientRect();
    const copy = document.getElementById('terminal-history-copy').getBoundingClientRect();
    return { overflow: panel.scrollHeight - panel.clientHeight, undo, copy };
  });
  assert.ok(layout.overflow <= 1, JSON.stringify(layout));
  assert.ok(Math.abs(layout.undo.y - layout.copy.y) < 4, JSON.stringify(layout));
  assert.ok(layout.undo.x >= layout.copy.x + layout.copy.width, JSON.stringify(layout));

  await command(page, 'git branch first');
  await command(page, 'git switch -c feat');
  await page.locator('#undo-command').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'undo-command');
  assert.equal(await page.locator('#command').inputValue(), 'git switch -c feat');
  assert.equal(await page.locator('#command-completions').isHidden(), true);
  await page.keyboard.press('Enter');
  assert.deepEqual(await repository(page), initial);
  assert.equal(await page.locator('#undo-command').isDisabled(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'command');
  assert.equal(await page.locator('#command').inputValue(), 'git branch first');
  assert.equal(await page.locator('#command-completions').isHidden(), true);

  await command(page, 'git switch -c feat');
  await undo(page);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'command');
  assert.equal(await page.locator('#command-completions').isHidden(), true);

  await scene(page, 'reset');
  await page.locator('#lesson-guide summary').click();
  await command(page, 'git reset --soft HEAD~1');
  assert.match(await page.locator('.lesson-badge').textContent(), /已完成/);
  await page.locator('#lesson-route').selectOption('mixed');
  await undo(page);
  assert.equal(await page.locator('#lesson-route').inputValue(), 'mixed');
  assert.doesNotMatch(await page.locator('.lesson-badge').textContent(), /已完成/);
  await command(page, 'git reset --mixed HEAD~1');
  assert.match(await page.locator('.lesson-badge').textContent(), /已完成/);
});
