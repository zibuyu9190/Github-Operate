const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { pathToFileURL } = require('node:url');

const project = fs.realpathSync(path.resolve(__dirname, '../..'));
const scratch = path.join(project, 'target', 'webui-validation');
const url = pathToFileURL(path.join(project, 'webui', 'index.html')).href;
let browser;

before(async () => {
  // Playwright 创建和清理的浏览器配置与截图临时目录也留在项目验证目录中。
  for (const directory of [path.dirname(scratch), scratch]) {
    fs.mkdirSync(directory, { recursive: true });
    assert.equal(fs.realpathSync(directory), directory, '验证目录不能指向项目之外');
  }
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = scratch;
  const executablePath = process.env.GIT_PLAYGROUND_CHROMIUM;
  assert.ok(executablePath, '请将 GIT_PLAYGROUND_CHROMIUM 指向本机 Chrome 或 Edge');
  const { chromium } = require('playwright');
  browser = await chromium.launch({ executablePath });
});
after(async () => browser?.close());

async function open(t, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(url);
  return page;
}

async function command(page, text) {
  await page.locator('#command').fill(text);
  await page.locator('#command').press('Enter');
  assert.match(await page.locator('#terminal .terminal-command-status').last().textContent(), /成功|待解决冲突/);
}

test('输入小写 h 可用 Tab 补全 HEAD，混合大小写可选祖先引用，均不自动执行', async t => {
  const page = await open(t);
  const input = page.locator('#command');
  await input.fill('git reset h');
  assert.equal(await page.locator('#command-completions code').first().textContent(), 'HEAD');
  await input.press('Tab');
  assert.equal(await input.inputValue(), 'git reset HEAD ');
  await input.fill('git reset HeAd~');
  await input.press('ArrowDown');
  await input.press('Enter');
  assert.equal(await input.inputValue(), 'git reset HEAD~1 ');
  assert.equal(await page.locator('.terminal-entry').count(), 0);
});

test('默认 main 与 dev 在三个身份中均为可直接切换的本地分支，重置和刷新恢复预设', async t => {
  const page = await open(t, { width: 390, height: 844 });
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    assert.equal(await page.locator('#graph .commit-node').count(), 3);
    assert.equal(await page.locator('#graph [data-ref="local:dev"]').count(), 1);
    assert.equal(await page.locator('#graph [data-ref="tracking:dev"]').count(), 1);
    assert.equal(await page.locator('.terminal-entry').count(), 0);
    assert.equal(await page.locator('#terminal-scope, #terminal-branch, .remote-editor-toolbar, .remote-editor-actions').count(), 0);
    await command(page, 'git switch dev');
    assert.match(await page.locator('#head-label').textContent(), /dev/);
    assert.match(await page.locator('#repository-status').textContent(), /origin\/dev/);
    await command(page, 'git status');
    assert.match(await page.locator('#terminal .terminal-output').last().textContent(), /当前分支：dev[\s\S]*相对 origin\/dev：领先 0，落后 0/);
    await page.locator('#undo-command').click();
    await page.locator('#undo-command').click();
    assert.match(await page.locator('#head-label').textContent(), /main/);
    assert.equal(await page.locator('#graph [data-ref="local:dev"]').count(), 1);
    assert.equal(await page.locator('.terminal-entry').count(), 0);
  }
  await page.locator('#terminal-local').click();
  await command(page, 'git branch -d dev');
  await page.locator('#restart').click();
  assert.equal(await page.locator('#graph [data-ref="local:dev"]').count(), 1);
  await page.locator('#undo-restart').click();
  assert.equal(await page.locator('#graph [data-ref="local:dev"]').count(), 0);
  await page.reload();
  assert.equal(await page.locator('#graph [data-ref="local:dev"]').count(), 1);
  await page.locator('.visual-panel').screenshot({ path: path.join(scratch, 'preset-dev-mobile.png') });
});

test('三个身份的 status 在终端与复制历史中保留状态分区和恢复提示', async t => {
  const page = await open(t, { width: 390, height: 844 });
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { async writeText(text) { window.copiedStatusHistory = text; } }
    });
  });
  const editor = page.locator('#file-editor');
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    await editor.fill(actor + ' 暂存快照\n');
    await command(page, 'git add hello.txt');
    await editor.fill(actor + ' 后续编辑\n');
    await command(page, 'git status');
    const output = await page.locator('#terminal .terminal-output').last().textContent();
    assert.match(output, /领先 0，落后 0/);
    assert.match(output, /领先\/落后仅比较提交历史/);
    assert.match(output, /待提交的更改（已暂存，尚未 commit）：[\s\S]*  修改：hello\.txt/);
    assert.match(output, /尚未暂存的更改（工作区相对暂存区）：[\s\S]*  修改：hello\.txt/);
    assert.match(output, /git restore --staged <文件>/);
    assert.match(output, /git restore <文件> 丢弃未暂存修改/);
    assert.equal(await page.locator('#terminal .terminal-output').last().locator('*').count(), 0);
    assert.equal(await editor.inputValue(), actor + ' 后续编辑\n');
    await page.evaluate(() => { window.copiedStatusHistory = ''; });
    await page.locator('#terminal-history-copy').click();
    await page.waitForFunction(() => Boolean(window.copiedStatusHistory));
    const copied = await page.evaluate(() => window.copiedStatusHistory);
    assert.ok(copied.includes(output));
    assert.match(copied, /命令数量：2/);
  }
});

test('三个身份对 rm --cached 和新文件保持标签、草稿推荐与终端状态一致', async t => {
  const page = await open(t, { width: 390, height: 844 });
  const editor = page.locator('#file-editor'), state = page.locator('#file-state');
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    await page.locator('#file-select').selectOption('hello.txt');
    await command(page, 'git rm --cached hello.txt');
    assert.match(await state.textContent(), /已暂存.*未跟踪/);
    assert.doesNotMatch(await state.textContent(), /未暂存|三个区域一致/);
    await editor.fill(actor + ' 未保存草稿\n');
    await command(page, 'git status');
    assert.match(await state.textContent(), /未跟踪/);
    assert.doesNotMatch(await state.textContent(), /未暂存|三个区域一致/);
    const output = await page.locator('#terminal .terminal-output').last().textContent();
    assert.match(output, /删除：hello\.txt/);
    assert.match(output, /未跟踪的文件（尚未 add）：[\s\S]*  hello\.txt/);
    assert.doesNotMatch(output, /尚未暂存的更改/);
    await page.locator('#new-file').click();
    await page.locator('#new-path').fill(actor + '-new.txt');
    await page.locator('#new-file-form button[type="submit"]').click();
    assert.match(await state.textContent(), /未跟踪/);
    assert.doesNotMatch(await state.textContent(), /未暂存|三个区域一致/);
    await editor.fill(actor + ' 新文件草稿\n');
    assert.match(await state.textContent(), /草稿未保存/);
    assert.doesNotMatch(await state.textContent(), /三个区域一致/);
    const recommendations = await page.locator('#quick-commands').textContent();
    assert.match(recommendations, /git add/);
    assert.ok(recommendations.includes(actor + '-new.txt'));
    await command(page, 'git add .');
    assert.match(await state.textContent(), /已暂存/);
    assert.doesNotMatch(await state.textContent(), /未跟踪|未暂存/);
    await editor.fill('<<<<<<< HEAD\n本地\n=======\n对方\n>>>>>>> other\n');
    assert.match(await state.textContent(), /草稿未保存.*仍有冲突标记/);
    await editor.fill(actor + ' add 后编辑\n');
    assert.doesNotMatch(await state.textContent(), /仍有冲突标记/);
    await command(page, 'git status');
    assert.match(await state.textContent(), /已暂存.*未暂存/);
  }
});

test('三个身份在 null 分支存在时进入分离 HEAD，终端与状态栏不显示该分支上游', async t => {
  const page = await open(t);
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    await command(page, 'git switch -c null');
    await command(page, 'git push -u origin null');
    await command(page, 'git switch --detach HEAD');
    await command(page, 'git status');
    const output = await page.locator('#terminal .terminal-output').last().textContent();
    assert.match(output, /分离 HEAD/);
    assert.doesNotMatch(output, /origin\/null|领先|落后/);
    assert.match(await page.locator('#repository-status').textContent(), /分离 HEAD/);
    assert.doesNotMatch(await page.locator('#repository-status .repository-status-upstream').textContent(), /origin\/null/);
    assert.doesNotMatch(await page.locator('#quick-commands').textContent(), /git (?:pull|push)\b/);
  }
});

test('打开三个弹窗时，问号快捷键不会叠加命令手册', async t => {
  const page = await open(t);
  for (const id of ['repository-browser', 'graph-viewer', 'help-dialog']) {
    const trigger = id === 'help-dialog' ? '#help-button' : 'button[aria-controls="' + id + '"]';
    await page.locator(trigger).click();
    const dialog = page.locator('#' + id);
    await dialog.locator('button').first().focus();
    await page.keyboard.press('?');
    assert.deepEqual(await page.locator('dialog[open]').evaluateAll(nodes => nodes.map(node => node.id)), [id]);
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
  }
  await page.locator('#help-button').focus();
  await page.keyboard.press('?');
  assert.equal(await page.locator('#help-dialog').evaluate(dialog => dialog.open), true);
});

test('协作者草稿与提交说明分别验证，推送后区分跟踪引用和共享分支', async t => {
  const page = await open(t);
  const editor = page.locator('#file-editor');
  await editor.fill('本地草稿\n');
  await page.locator('#terminal-remote').click();
  assert.doesNotMatch(await editor.inputValue(), /本地草稿/);
  await editor.fill('协作者草稿\n');
  await page.locator('#terminal-local').click();
  assert.match(await editor.inputValue(), /本地草稿/);
  await page.locator('#terminal-remote').click();
  assert.match(await editor.inputValue(), /协作者草稿/);
  await command(page, 'git add hello.txt');
  for (const value of ['', '   ']) {
    await page.locator('#command').fill('git commit -m ' + JSON.stringify(value));
    await page.locator('#command').press('Enter');
    assert.match(await page.locator('#terminal .terminal-command-status').last().textContent(), /失败/);
  }
  await command(page, 'git commit -m "提交协作者草稿"');
  await command(page, 'git push');
  await page.locator('#remote-sync summary').click();
  const mainSync = page.locator('#remote-sync tr').filter({ has: page.getByRole('rowheader', { name: 'main', exact: true }) });
  assert.deepEqual(await mainSync.locator('td').allTextContents(), ['C3', 'C3']);
  assert.match(await page.locator('#repository-status .repository-status-upstream').textContent(), /origin\/main/);
});

test('合并负责人获取两人的分支、解决冲突并统一推送，三方状态各自保留', async t => {
  const page = await open(t, { width: 390, height: 844 });
  const editor = page.locator('#file-editor');
  const input = page.locator('#command');
  const history = page.locator('#terminal-history-copy');
  const allHistory = page.locator('#terminal-history-copy-all');
  const devSync = page.locator('#remote-sync tr').filter({ has: page.getByRole('rowheader', { name: 'dev', exact: true }) });
  const tips = () => devSync.locator('td').allTextContents();
  await command(page, 'git switch dev');
  await command(page, 'git push -u origin dev');
  await command(page, 'git switch -c feature-order');
  await editor.fill('订单改动\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "订单开发"');
  await command(page, 'git push -u origin feature-order');
  await editor.fill('我的草稿\n');
  await input.fill('我的待执行命令');

  await page.locator('#terminal-remote').click();
  await command(page, 'git fetch origin');
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-cart');
  await editor.fill('购物车改动\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "购物车开发"');
  await command(page, 'git push -u origin feature-cart');
  await editor.fill('协作者草稿\n');
  await input.fill('协作者待执行命令');

  await page.getByRole('group', { name: '选择命令执行身份' }).getByRole('button', { name: '合并负责人' }).click();
  await page.locator('#remote-sync summary').click();
  assert.equal(await page.locator('#editor-integrator').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#repository-status').textContent(), /合并负责人本地仓库/);
  assert.deepEqual(await tips(), ['C2', 'C2']);
  const orderSync = page.locator('#remote-sync tr').filter({ has: page.getByRole('rowheader', { name: 'feature-order', exact: true }) });
  assert.deepEqual(await orderSync.locator('td').allTextContents(), ['C3', '尚未获取未同步']);
  assert.equal(await history.isDisabled(), true);
  assert.equal(await allHistory.isEnabled(), true);
  assert.equal(await input.inputValue(), '');
  await command(page, 'git fetch origin');
  await command(page, 'git switch dev');
  await command(page, 'git merge origin/dev');
  const suggestedCommands = () => page.locator('#quick-commands code').allTextContents();
  assert.deepEqual((await suggestedCommands()).slice(0, 2), ['git merge origin/feature-order', 'git merge origin/feature-cart']);
  await command(page, 'git merge origin/feature-order');
  assert.equal((await suggestedCommands())[0], 'git merge origin/feature-cart');
  await command(page, 'git merge origin/feature-cart');
  assert.equal(await page.locator('.file-marker-warning').count(), 1);
  await editor.fill('保留订单和购物车改动\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git merge --continue');
  assert.deepEqual(await tips(), ['C2', 'C2']);
  await command(page, 'git push');
  assert.deepEqual(await tips(), ['C5', 'C5']);
  assert.match(await page.locator('#terminal .terminal-command').last().textContent(), /合并负责人 · dev/);

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { async writeText(text) { window.copiedHistory = text; } }
    });
  });
  await history.click();
  await page.waitForFunction(() => Boolean(window.copiedHistory));
  const copied = await page.evaluate(() => window.copiedHistory);
  assert.match(copied, /复制范围：合并负责人/);
  assert.match(copied, /命令数量：8/);
  assert.doesNotMatch(copied, /订单开发|购物车开发/);
  await allHistory.click();
  await page.waitForFunction(() => window.copiedHistory?.includes('复制范围：全部角色'));
  const all = await page.evaluate(() => window.copiedHistory);
  assert.match(all, /命令数量：20/);
  assert.match(all, /【我的本地】[\s\S]*订单开发[\s\S]*【协作者本地】[\s\S]*购物车开发[\s\S]*【合并负责人】[\s\S]*git merge --continue/);
  assert.match(all, /待解决冲突/);
  assert.doesNotMatch(all, /待执行命令/);

  await page.locator('button[aria-controls="repository-browser"]').click();
  assert.match(await page.locator('#repository-browser .repo-badge').textContent(), /合并负责人视角/);
  await page.keyboard.press('Escape');
  await page.locator('#terminal-local').click();
  assert.equal(await input.inputValue(), '我的待执行命令');
  assert.equal(await editor.inputValue(), '我的草稿\n');
  assert.match(await page.locator('#head-file').textContent(), /订单改动/);
  assert.deepEqual(await tips(), ['C5', 'C2未同步']);
  await page.locator('#terminal-remote').click();
  assert.equal(await input.inputValue(), '协作者待执行命令');
  assert.equal(await editor.inputValue(), '协作者草稿\n');
  assert.match(await page.locator('#head-file').textContent(), /购物车改动/);
  assert.deepEqual(await tips(), ['C5', 'C2未同步']);
});

test('辅助身份仓库隔离未获取分支，跟踪进度在 fetch 前后明确区分', async t => {
  const page = await open(t);
  const editor = page.locator('#file-editor');
  const input = page.locator('#command');
  const upstream = page.locator('#repository-status .repository-status-upstream');
  const mainSync = page.locator('#remote-sync tr').filter({ has: page.getByRole('rowheader', { name: 'main', exact: true }) });
  async function expectBranchList(present, absent) {
    await command(page, 'git branch -a');
    const output = await page.locator('#terminal .terminal-output').last().textContent();
    for (const name of present) assert.ok(output.includes(name), output);
    for (const name of absent) assert.ok(!output.includes(name), output);
  }
  await command(page, 'git branch private-local');
  await page.locator('#terminal-remote').click();
  await expectBranchList([], ['private-local']);
  await command(page, 'git branch private-collaborator');
  await page.locator('#terminal-integrator').click();
  await expectBranchList([], ['private-local', 'private-collaborator']);
  await input.fill('git commit');
  assert.match(await page.locator('#command-assist-hint').textContent(), /合并负责人.*git push/);

  await page.locator('#terminal-local').click();
  await command(page, 'git push -u origin private-local');
  await editor.fill('共享 main 的新进度\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "更新 main"');
  await command(page, 'git push');
  await page.locator('#terminal-integrator').click();
  await expectBranchList([], ['private-local']);
  assert.match(await upstream.textContent(), /落后 0 个提交/);
  await page.locator('#remote-sync summary').click();
  assert.deepEqual(await mainSync.locator('td').allTextContents(), ['C3', 'C2未同步']);

  await command(page, 'git fetch origin');
  await expectBranchList(['origin/private-local'], ['private-collaborator']);
  assert.match(await upstream.textContent(), /落后 1 个提交/);
  assert.deepEqual(await mainSync.locator('td').allTextContents(), ['C3', 'C3']);
  await command(page, 'git merge origin/main');
  assert.match(await upstream.textContent(), /落后 0 个提交/);
});

test('共享远程初始为空时，首次推送为辅助身份建仓，后续更新各自获取', async t => {
  const page = await open(t);
  await page.addInitScript(() => {
    // 在生产初始化前提供空远程测试数据，沿用实际界面和命令入口。
    Object.defineProperty(window, 'GitSimulator', {
      configurable: true,
      set(api) {
        Object.defineProperty(window, 'GitSimulator', { configurable: true, writable: true, value: api });
        const loadScene = api.Simulator.prototype.loadScene;
        api.Simulator.prototype.loadScene = function (scene) {
          loadScene.call(this, scene);
          this.state.remote = { commits: {}, branches: {} };
          this.state.tracking = {};
          this.state.upstreams = {};
        };
      }
    });
  });
  await page.reload();
  const collaborators = page.locator('#terminal-remote, #terminal-integrator');
  for (const button of await collaborators.all()) assert.equal(await button.isDisabled(), true);
  assert.equal(await page.locator('#editor-integrator').isDisabled(), true);

  await command(page, 'git push -u origin main');
  for (const button of await collaborators.all()) assert.equal(await button.isEnabled(), true);
  await command(page, 'git switch dev');
  await command(page, 'git push -u origin dev');
  const devOption = page.locator('#graph [data-ref="tracking:dev"]');
  await page.locator('#editor-integrator').click();
  assert.match(await page.locator('#head-label').textContent(), /合并负责人 · main/);
  assert.equal(await devOption.count(), 0);
  await command(page, 'git fetch origin');
  assert.equal(await devOption.count(), 1);
  await page.locator('#terminal-remote').click();
  assert.equal(await devOption.count(), 0);

  await page.locator('#restart').click();
  for (const button of await collaborators.all()) assert.equal(await button.isDisabled(), true);
  await page.locator('#undo-restart').click();
  assert.equal(await page.locator('#terminal-remote').getAttribute('aria-pressed'), 'true');
  assert.equal(await devOption.count(), 0);
  await page.locator('#terminal-integrator').click();
  assert.equal(await devOption.count(), 1);
});

test('场景重置清空合并负责人状态并可撤销恢复', async t => {
  const page = await open(t);
  const integrator = page.locator('#terminal-integrator');
  const input = page.locator('#command');
  const editor = page.locator('#file-editor');
  await integrator.click();
  await command(page, 'git switch -c integration');
  await editor.fill('合并负责人草稿\n');
  await input.fill('git status');
  await page.locator('#restart').click();
  await integrator.click();
  assert.doesNotMatch(await page.locator('#head-label').textContent(), /integration/);
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.locator('#terminal-history-copy').isDisabled(), true);
  await page.locator('#undo-restart').click();
  assert.equal(await integrator.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#head-label').textContent(), /integration/);
  assert.equal(await editor.inputValue(), '合并负责人草稿\n');
  assert.equal(await input.inputValue(), 'git status');
  assert.match(await page.locator('#terminal-history-copy').textContent(), /（1）/);
});

test('撤销重置恢复协作者冲突，选择删除后仍可暂存并继续', async t => {
  const page = await open(t);
  await page.locator('#terminal-remote').click();
  await command(page, 'git branch other');
  await command(page, 'git rm hello.txt');
  await command(page, 'git commit -m "删除"');
  await command(page, 'git switch other');
  await page.locator('#file-select').selectOption('hello.txt');
  const editor = page.locator('#file-editor');
  await editor.fill('另一分支修改\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "修改"');
  await command(page, 'git switch main');
  await command(page, 'git merge other');
  await page.locator('#restart').click();
  assert.equal(await page.locator('.file-marker-warning').count(), 0);
  await page.locator('#undo-restart').click();
  const warning = page.locator('.file-marker-warning');
  assert.equal(await warning.count(), 1);
  await editor.fill('标题\n==========\n正常正文\n');
  assert.equal(await warning.count(), 0);
  await editor.fill('>>>>>>> other\n');
  assert.equal(await warning.count(), 1);
  await page.locator('#use-ours').click();
  assert.equal(await page.locator('#file-select').inputValue(), 'hello.txt');
  assert.equal(await warning.count(), 0);
  await command(page, 'git add hello.txt');
  await command(page, 'git merge --continue');
  assert.equal(await page.locator('#file-select option[value="hello.txt"]').count(), 0);
});

test('撤销重置恢复双方仓库、未保存草稿和命令历史', async t => {
  const page = await open(t);
  const undo = page.getByRole('button', { name: '撤销重置' });
  const editor = page.locator('#file-editor');
  const input = page.locator('#command');
  const historyCopy = page.locator('#terminal-history-copy');
  assert.equal(await undo.isDisabled(), true);

  await editor.fill('本地提交\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "重置前的提交"');
  await editor.fill('本地暂存\n');
  await command(page, 'git add hello.txt');
  await editor.fill('本地草稿\n');
  await input.fill('local draft');
  await page.locator('#terminal-remote').click();
  await editor.fill('协作者提交\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "协作者提交"');
  await command(page, 'git push');
  const remoteSync = await page.locator('#remote-sync table').textContent();
  await editor.fill('协作者草稿\n');
  await input.fill('remote draft');

  await page.locator('#replay').click();
  await page.locator('#restart').click();
  assert.equal(await page.locator('#replay').getAttribute('aria-pressed'), 'false');
  assert.equal(await undo.isEnabled(), true);
  assert.equal(await historyCopy.isDisabled(), true);
  assert.equal(await input.inputValue(), '');
  await command(page, 'git switch -c reset-work');
  await undo.click();

  assert.equal(await undo.isDisabled(), true);
  assert.equal(await page.locator('#terminal-remote').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#head-file').textContent(), /协作者提交/);
  assert.equal(await page.locator('#remote-sync table').textContent(), remoteSync);
  assert.equal(await editor.inputValue(), '协作者草稿\n');
  assert.equal(await input.inputValue(), 'remote draft');
  assert.equal(await historyCopy.textContent(), '复制历史（3）');
  assert.doesNotMatch(await page.locator('#terminal').textContent(), /reset-work/);
  await input.press('ArrowUp');
  assert.equal(await input.inputValue(), 'git push');
  await input.press('ArrowDown');
  assert.equal(await input.inputValue(), 'remote draft');

  await page.locator('#terminal-local').click();
  assert.equal(await input.inputValue(), 'local draft');
  assert.equal(await historyCopy.textContent(), '复制历史（3）');
  assert.match(await page.locator('#head-file').textContent(), /本地提交/);
  assert.match(await page.locator('#index-file').textContent(), /本地暂存/);
  assert.equal(await editor.inputValue(), '本地草稿\n');
  await command(page, 'git branch');
  assert.doesNotMatch(await page.locator('#terminal .terminal-output').last().textContent(), /reset-work/);
});

test('撤销只保留最近一次重置，恢复验收后用完，切换场景或刷新后失效', async t => {
  const page = await open(t, { width: 320, height: 800 });
  const restart = page.locator('#restart');
  const undo = page.locator('#undo-restart');
  const scenario = key => page.locator(`#scenes [data-scene="${key}"]`);
  const route = page.locator('#lesson-route');
  const badge = page.locator('.lesson-badge');
  const input = page.locator('#command');
  const undoBox = await undo.boundingBox();
  assert.ok(undoBox && undoBox.x >= 0 && undoBox.x + undoBox.width <= 320);
  await scenario('reset').click();
  await page.locator('#lesson-guide summary').click();
  await route.selectOption('mixed');
  await command(page, 'git reset --mixed HEAD~1');
  assert.match(await badge.textContent(), /已完成/);
  await input.fill('older draft');
  await restart.click();
  assert.match(await badge.textContent(), /待完成/);

  await route.selectOption('hard');
  await command(page, 'git reset --hard HEAD~1');
  await input.fill('latest draft');
  await scenario('reset').click();
  assert.match(await badge.textContent(), /待完成/);
  await route.selectOption('soft');
  await undo.click();
  assert.equal(await route.inputValue(), 'hard');
  assert.match(await badge.textContent(), /已完成/);
  assert.equal(await input.inputValue(), 'latest draft');
  assert.equal(await undo.isDisabled(), true);

  await restart.click();
  await scenario('basic').click();
  assert.equal(await undo.isDisabled(), true);
  await restart.click();
  assert.equal(await undo.isEnabled(), true);
  await page.reload();
  assert.equal(await undo.isDisabled(), true);
});

async function completeGraph(page, { fitted = false, allowHorizontalScroll = false } = {}) {
  const bounds = await page.locator('#graph').evaluate((svg, opts) => {
    const stage = svg.parentElement;
    const frame = stage.getBoundingClientRect();
    const graph = svg.getBoundingClientRect();
    const caption = stage.querySelector('.canvas-caption');
    const inside = (box, area) => box.left >= area.left - 1 && box.right <= area.right + 1 &&
      box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    const shapes = [...svg.querySelectorAll('.commit-node, .branch-tag, .commit-edge')];
    const noHorizontalOverflow = opts.allowHorizontalScroll || stage.scrollWidth <= stage.clientWidth + 1;
    const fitsFrame = !opts.fitted || (inside(graph, frame) && stage.scrollHeight <= stage.clientHeight + 1);
    return {
      nodes: svg.querySelectorAll('.commit-node').length,
      scale: svg.getScreenCTM().a,
      width: graph.width,
      height: graph.height,
      stageHeight: stage.clientHeight,
      fits: graph.width > 0 && graph.height > 0 && stage.clientHeight >= 140 &&
        shapes.every(shape => inside(shape.getBoundingClientRect(), graph)) &&
        (!caption.getClientRects().length || caption.getBoundingClientRect().bottom <= graph.top + 1) &&
        noHorizontalOverflow && fitsFrame
    };
  }, { fitted, allowHorizontalScroll });
  assert.ok(bounds.nodes > 0 && bounds.scale > 0 && bounds.fits, JSON.stringify(bounds));
  return bounds;
}

test('分叉场景初次进入和展开详情时，所有节点、标签与连线都完整显示', async t => {
  const page = await open(t, { width: 1366, height: 768 });
  for (const scene of ['remote', 'rescue']) {
    await page.locator(`#scenes [data-scene="${scene}"]`).click();
    await completeGraph(page, { fitted: true });
    await page.locator('#graph .commit-node').first().press('Enter');
    await page.locator('#commit-summary').click();
    await completeGraph(page);
    await page.locator('#lesson-guide summary').click();
    await completeGraph(page);
    await page.locator('#lesson-guide summary').click();
    await page.locator('#commit-summary').click();
  }
});

/** 使用浏览器实际计算的 SVG 路径检测交叉，覆盖标签 transform 与响应式缩放。 */
async function noCrossingGraph(page, { fitted = false } = {}) {
  const result = await page.locator('#graph').evaluate(svg => {
    const routes = [...svg.querySelectorAll('.commit-edge')].map((path, i) => {
      const length = path.getTotalLength(), matrix = path.getCTM(), points = [];
      for (let step = 0; step <= 160; step++) points.push(path.getPointAtLength(length * step / 160).matrixTransform(matrix));
      return { key: 'edge-' + i, edge: true, points };
    });
    const meet = (a, b, c, d) => {
      if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
          Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y)) return false;
      const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
    };
    const crossings = [];
    for (let i = 0; i < routes.length; i++) for (const other of routes.slice(i + 1)) {
      const route = routes[i];
      if (route.points.slice(1).some((point, k) => other.points.slice(1).some((end, j) => meet(route.points[k], point, other.points[j], end)))) crossings.push([route.key, other.key]);
    }
    return {
      crossings,
      lanes: [...new Set([...svg.querySelectorAll('.commit-node')].map(node => Math.round(node.transform.baseVal.consolidate().matrix.e)))]
    };
  });
  assert.deepEqual(result.crossings, []);
  assert.equal(result.lanes.length, 2);
  await completeGraph(page, { fitted });
}

test('--no-ff 的提交图在桌面、手机横竖屏和放大图中均保留两条清楚的竖直轨道', async t => {
  const page = await open(t, { width: 1366, height: 768 });
  await command(page, 'git switch dev'); await command(page, 'git push -u origin dev');
  for (let i = 0; i < 2; i++) {
    await page.locator('#file-editor').fill('功能开发 ' + i + '\n');
    await command(page, 'git add hello.txt'); await command(page, 'git commit -m "功能开发"');
  }
  await command(page, 'git push'); await command(page, 'git switch main');
  await command(page, 'git merge --no-ff origin/dev');
  await noCrossingGraph(page, { fitted: true });
  await command(page, 'git push');
  for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await noCrossingGraph(page);
    if (viewport.width === 1366) await page.locator('.visual-panel').screenshot({ path: path.join(scratch, 'no-ff-desktop.png') });
    await page.locator('#graph-expand').click();
    await noCrossingGraph(page);
    await page.getByRole('button', { name: '适应大图画布' }).click();
    await noCrossingGraph(page, { fitted: true });
    if (viewport.width === 390) await page.locator('#graph-viewer').screenshot({ path: path.join(scratch, 'no-ff-mobile.png') });
    await page.getByRole('button', { name: '关闭放大图' }).click();
    await noCrossingGraph(page);
  }
});

test('长历史在新增提交、重播、缩放、适应、放大查看与窄屏下始终完整清晰', async t => {
  const page = await open(t);
  assert.equal(await page.locator('#scenes button').count(), 9);
  assert.equal(await page.locator('#scene-number').textContent(), '场景 01 / 09');
  await page.evaluate(() => {
    const input = document.getElementById('command');
    const form = document.getElementById('command-form');
    const editor = document.getElementById('file-editor');
    for (let i = 0; i < 15; i++) {
      editor.value = '长历史测试 ' + i + '\n';
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      for (const text of ['git add hello.txt', 'git commit -m "测试 ' + i + '"']) {
        input.value = text;
        form.requestSubmit();
      }
    }
  });
  const main = await completeGraph(page);
  assert.equal(main.nodes, 18);
  await page.locator('#replay').click();
  assert.equal((await completeGraph(page)).nodes, 17);
  await page.locator('#replay[aria-pressed="false"]').waitFor();
  assert.equal((await completeGraph(page)).nodes, 18);

  await page.locator('#zoom-out').click();
  assert.ok((await completeGraph(page)).scale < main.scale);
  await page.locator('#zoom-default').click();
  assert.ok(Math.abs((await completeGraph(page)).scale - main.scale) < .01);
  await page.locator('#zoom-in').click();
  await page.locator('#zoom-in').click();
  const mainZoomed = await completeGraph(page, { allowHorizontalScroll: true });
  assert.ok(mainZoomed.scale > main.scale);
  assert.equal(await page.locator('#zoom-in').isDisabled(), true);

  await page.locator('#zoom-reset').click();
  const mainFitted = await completeGraph(page, { fitted: true });

  await page.locator('#graph-expand').click();
  const expanded = await completeGraph(page);
  assert.ok(expanded.width > main.width, '放大弹窗应自动利用更宽视口重排提交列表');
  await page.getByRole('button', { name: '适应大图画布' }).click();
  await completeGraph(page, { fitted: true });
  await page.locator('#graph .commit-node').first().press('Enter');
  await page.locator('.graph-viewer-details > summary').click();
  await completeGraph(page, { fitted: true });
  await page.getByRole('button', { name: '恢复大图默认缩放' }).click();
  await completeGraph(page);
  await page.getByRole('button', { name: '关闭放大图' }).click();
  await page.locator('.visual-panel #graph').waitFor();
  const restored = await completeGraph(page, { fitted: true });
  assert.ok(Math.abs(restored.scale - mainFitted.scale) < .02);

  await page.setViewportSize({ width: 412, height: 860 });
  await page.locator('#zoom-default').click();
  await completeGraph(page);
  await page.locator('#scenes [data-scene="remote"]').click();
  await completeGraph(page, { fitted: true });
});

test('桌面宽屏采用三栏左右布局与 1+2 文件对比，点击提交行不误弹放大图', async t => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    const page = await open(t, viewport);
    const geometry = await page.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const nodes = [...document.querySelectorAll('#graph .commit-node')].map(n => n.transform.baseVal.consolidate().matrix.f);
      return {
        visual: box('.visual-panel'),
        files: box('.files-panel'),
        dock: box('.dock-column'),
        transition: box('.transition-card'),
        work: box('.work-area'),
        index: box('.index-area'),
        head: box('.head-area'),
        nodeYs: nodes
      };
    });
    assert.ok(geometry.files.left >= geometry.visual.right - 1, '中栏文件区应在左栏提交图右侧');
    assert.ok(geometry.dock.left >= geometry.files.right - 1, '右栏命令终端应在中栏文件区右侧');
    assert.ok(Math.abs(geometry.visual.top - geometry.files.top) < 2 && Math.abs(geometry.visual.top - geometry.dock.top) < 2, '三栏应顶部对齐');
    assert.ok(geometry.transition.top >= geometry.visual.bottom - 1 && geometry.transition.width > geometry.visual.width + 100, '变化讲解条应横跨左中两栏底部');
    assert.ok(geometry.work.bottom <= geometry.index.top + 1 && geometry.index.right <= geometry.head.left + 1, '中栏文件区应采用上工作区、下暂存与当前提交双列排版');
    assert.ok(geometry.nodeYs[0] < geometry.nodeYs[1] && geometry.nodeYs[1] < geometry.nodeYs[2], '纵向提交图最新提交应在最上方');

    await page.locator('#graph .commit-node').nth(1).click();
    assert.equal(await page.locator('#graph-viewer').evaluate(d => d.open), false, '点击提交行仅选中提交，不误弹放大查看');
    assert.match(await page.locator('#commit-summary').textContent(), /^C1 · /);
    await page.locator('#graph-expand').click();
    assert.equal(await page.locator('#graph-viewer').evaluate(d => d.open), true);
  }
});

test('矮窗口（1024x480）允许页面纵向滚动并可正常编辑保存文件', async t => {
  const page = await open(t, { width: 1024, height: 480 });
  const scrollable = await page.evaluate(() => ({
    overflowY: getComputedStyle(document.body).overflowY,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight
  }));
  assert.notEqual(scrollable.overflowY, 'hidden');
  assert.ok(scrollable.scrollHeight > scrollable.innerHeight);

  const editor = page.locator('#file-editor');
  const save = page.locator('#save-file');
  await editor.scrollIntoViewIfNeeded();
  const editorBox = await editor.boundingBox();
  assert.ok(editorBox && editorBox.height >= 60);
  await editor.fill('矮窗口编辑保存测试\n');
  await save.scrollIntoViewIfNeeded();
  await save.click();
  assert.equal(await page.locator('#editor-status').textContent(), '编辑后保存到工作区');
  assert.match(await page.locator('#file-message').textContent(), /已保存到工作区/);
});

test('双栏布局中命令终端右侧保留 8px 空隙', async t => {
  const page = await open(t);
  for (const width of [2560, 1920, 1440, 1024, 844, 640]) {
    await page.setViewportSize({ width, height: width < 960 ? 390 : 900 });
    const { right, viewport, scrollWidth } = await page.evaluate(() => ({
      right: document.querySelector('.command-panel').getBoundingClientRect().right,
      viewport: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));
    assert.equal(viewport - right, 8, `窗口宽 ${width}px 时终端右侧应留 8px`);
    assert.equal(scrollWidth, viewport, `窗口宽 ${width}px 时页面不应横向溢出`);
  }
});

test('手机横屏保持左右双栏布局，手机竖屏将命令行置于提交图正下方', async t => {
  const page = await open(t, { width: 844, height: 390 });
  const landscape = await page.evaluate(() => {
    const stage = document.querySelector('.stage-column').getBoundingClientRect();
    const dock = document.querySelector('.dock-column').getBoundingClientRect();
    const visual = document.querySelector('.visual-panel').getBoundingClientRect();
    const cmd = document.querySelector('.command-panel').getBoundingClientRect();
    const input = document.getElementById('command').getBoundingClientRect();
    return {
      stageRight: stage.right,
      dockLeft: dock.left,
      visualTop: visual.top,
      visualBottom: visual.bottom,
      cmdTop: cmd.top,
      cmdWidth: cmd.width,
      inputTop: input.top,
      overflowY: getComputedStyle(document.body).overflowY
    };
  });
  assert.notEqual(landscape.overflowY, 'hidden');
  assert.ok(landscape.dockLeft >= landscape.stageRight - 1, '横屏下命令行应在左侧舞台右侧');
  assert.ok(Math.abs(landscape.visualTop - landscape.cmdTop) < 10, '横屏下提交图与命令行应顶部对齐');
  assert.ok(landscape.cmdWidth >= 240, '横屏下命令行面板应保持可用宽度');
  assert.ok(landscape.inputTop < landscape.visualBottom + 80, '横屏下命令输入框不应被空白终端撑到底部');

  await page.setViewportSize({ width: 390, height: 844 });
  const portrait = await page.evaluate(() => {
    const visual = document.querySelector('.visual-panel').getBoundingClientRect();
    const cmd = document.querySelector('.command-panel').getBoundingClientRect();
    const files = document.querySelector('.files-panel').getBoundingClientRect();
    const stateRect = document.getElementById('file-state').getBoundingClientRect();
    const selectRect = document.getElementById('file-select').getBoundingClientRect();
    const overlap =
      stateRect.left < selectRect.right &&
      stateRect.right > selectRect.left &&
      stateRect.top < selectRect.bottom &&
      stateRect.bottom > selectRect.top;
    return {
      visualBottom: visual.bottom,
      cmdTop: cmd.top,
      cmdBottom: cmd.bottom,
      filesTop: files.top,
      fileHeaderOverlap: overlap
    };
  });
  assert.ok(portrait.cmdTop >= portrait.visualBottom - 1, '竖屏下命令行应在提交图下方');
  assert.ok(portrait.filesTop >= portrait.cmdBottom - 1, '竖屏下文件区应在命令行下方');
  assert.equal(portrait.fileHeaderOverlap, false, '竖屏下文件状态标签不能与文件下拉框重叠');
});
