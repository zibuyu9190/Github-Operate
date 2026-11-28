const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { before, after, test } = require('node:test');
const { pathToFileURL } = require('node:url');
const project = fs.realpathSync(path.resolve(__dirname, '../..'));
const scratch = path.join(project, 'target', 'webui-validation');
let browser;

before(async () => {
  fs.mkdirSync(scratch, { recursive: true });
  assert.equal(fs.realpathSync(scratch), scratch, '浏览器验证目录必须留在当前项目内');
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = scratch;
  assert.ok(process.env.GIT_PLAYGROUND_CHROMIUM);
  browser = await require('playwright').chromium.launch({ executablePath: process.env.GIT_PLAYGROUND_CHROMIUM });
});
after(async () => browser?.close());

async function open(t, viewport = { width: 1440, height: 1000 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'GitSimulator', {
      configurable: true,
      set(api) {
        Object.defineProperty(window, 'GitSimulator', { configurable: true, writable: true, value: api });
        const snapshot = api.Simulator.prototype.snapshot;
        api.Simulator.prototype.snapshot = function () {
          if (this.scene) window.practiceSimulator = this;
          return snapshot.call(this);
        };
      }
    });
  });
  await page.goto(pathToFileURL(path.join(project, 'webui', 'index.html')).href);
  return page;
}

async function command(page, text, success = true) {
  await page.locator('#command').fill(text);
  await page.locator('#command-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('.terminal-command-status').last().textContent(), success ? /成功|待解决冲突/ : /失败/);
}
async function feature(page) {
  await command(page, 'git switch dev'); await command(page, 'git switch -c feature-order');
  await page.locator('#file-editor').fill('订单功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "订单功能"', 'git push -u origin feature-order']) await command(page, text);
}
async function create(page, draft = false, title = '订单功能 PR') {
  await page.locator('#pr-open').click();
  await page.locator('#pr-new').click();
  await page.locator('#pr-create-title').fill(title);
  await page.locator('#pr-create-body').fill('新增订单功能；需要确认与购物车兼容。');
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-create-draft').setChecked(draft);
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /#1/);
}
const role = (page, actor) => page.locator('#pr-actor').selectOption(actor);
const close = page => page.locator('#pr-dialog').getByRole('button', { name: '关闭', exact: true }).click();
const state = page => page.evaluate(() => window.practiceSimulator.snapshot());
const conversation = page => page.locator('#pr-tab-conversation').click();
const files = page => page.locator('#pr-tab-files').click();
const checkTab = page => page.locator('#pr-tab-checks').click();
async function review(page) {
  await files(page);
  if (await page.locator('#pr-review-form').isHidden()) await page.locator('#pr-start-review').click();
}
async function submitReview(page, decision) {
  await page.locator('#pr-review-' + decision).check();
  await page.getByRole('button', { name: '提交审核' }).click();
}
async function checks(page) {
  await checkTab(page);
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('模拟检查订单新增、购物车提交订单和失败边界，结果符合预期');
  await page.locator('#pr-check-success').click();
  await conversation(page);
}

test('桌面 PR 必须能用真实滚轮到达检查与合并，自动点击不能代替滚动验收', async t => {
  const page = await open(t, { width: 1366, height: 768 });
  await feature(page); await create(page); await role(page, 'integrator');
  const dialog = page.locator('#pr-dialog'), box = await dialog.boundingBox();
  await page.mouse.move(box.x + box.width * .75, box.y + 300);
  await page.mouse.wheel(0, 650);
  await page.waitForFunction(() => document.querySelector('#pr-dialog').scrollTop > 0, undefined, { timeout: 1500 });
  await page.mouse.wheel(0, 650);
  await page.waitForFunction(() => {
    const dialog = document.querySelector('#pr-dialog').getBoundingClientRect();
    const button = document.querySelector('#pr-merge').getBoundingClientRect();
    const header = document.querySelector('.pr-header').getBoundingClientRect();
    return button.top >= header.bottom && button.bottom <= dialog.bottom;
  }, undefined, { timeout: 1500 });
  await checkTab(page);
  await dialog.screenshot({ path: path.join(scratch, 'pr-review-wheel-desktop.png') });
});

test('PR 多提交差异显示共同祖先，保留真实父提交；新建 PR 回到讨论页且日志归属准确', async t => {
  const page = await open(t);
  await feature(page);
  await page.locator('#file-editor').fill('订单第二版\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版"', 'git push']) await command(page, text);
  await create(page);
  await page.getByRole('button', { name: '文件变化（1）', exact: true }).click();
  const diff = await page.locator('#pr-diff').textContent();
  assert.match(diff, /相对共同祖先 C2/);
  assert.doesNotMatch(diff, /相对第一父提交 C2|父提交：C2/);
  assert.deepEqual((await state(page)).remote.commits.C4.parents, ['C3']);
  await page.locator('#pr-new').click();
  await page.locator('#pr-create-title').fill('发布到 main');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.equal(await page.locator('#pr-comment-body').isVisible(), true);
  await role(page, 'integrator'); await page.locator('#pr-protection').check();
  assert.doesNotMatch(await page.locator('#pr-undo').getAttribute('title'), /PR #2/);
  await close(page);
  const logs = await page.locator('#terminal').textContent();
  assert.match(logs, /PR 平台 · 设置分支保护/);
  await page.locator('#terminal-local').click();
  assert.match(await page.locator('#terminal').textContent(), /PR #2 · 创建 PR/);
});

test('作者可评论和查看检查，模拟测试表单仅向负责人开放且按运行清空', async t => {
  const page = await open(t);
  await feature(page); await create(page);
  await page.locator('#pr-comment-body').fill('只评论，不代表批准');
  await page.getByRole('button', { name: '发表评论' }).click();
  assert.match(await page.locator('.pr-review-comment').textContent(), /只评论，不代表批准/);
  assert.equal(await page.locator('#pr-comment-body').inputValue(), '');
  assert.equal(await page.locator('#pr-merge-strategy').count(), 0);
  await checkTab(page);
  assert.equal(await page.locator('#pr-run-checks').count(), 0);
  await role(page, 'integrator');
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('旧失败说明');
  await page.locator('#pr-check-failure').click();
  for (const actor of ['local', 'remote']) {
    await role(page, actor);
    assert.match(await page.locator('.pr-check-list').textContent(), /模拟业务测试.*失败.*旧失败说明/);
    assert.equal(await page.locator('#pr-run-checks').count(), 0);
    assert.equal(await page.locator('#pr-check-report').count(), 0);
  }
  await role(page, 'integrator');
  await page.locator('#pr-run-checks').click();
  assert.equal(await page.locator('#pr-check-report').inputValue(), '');
});

test('来源变化时隔离旧行草稿，并在对话保留已经提交的旧版本讨论', async t => {
  const page = await open(t);
  await feature(page); await create(page); await role(page, 'remote'); await files(page);
  const oldLine = page.getByRole('button', { name: '评论 hello.txt · 旧行 1' });
  await oldLine.click();
  await page.locator('#pr-inline-comment').fill('先核对被替换的问候');
  await page.getByRole('button', { name: '提交讨论' }).click();
  assert.match(await page.locator('#pr-diff .pr-thread').textContent(), /旧行 1.*先核对被替换的问候/);
  assert.equal(await page.locator('#pr-inline-comment').count(), 0);
  await page.getByRole('button', { name: '评论 hello.txt · 新行 1' }).click();
  await page.locator('#pr-inline-comment').fill('尚未提交的新行意见');
  await close(page); await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('修订后的订单功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "修订文件"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click(); await role(page, 'remote');
  assert.equal(await page.locator('#pr-diff .pr-thread').count(), 0);
  assert.equal(await page.locator('#pr-inline-comment').count(), 0);
  await page.getByRole('button', { name: '评论 hello.txt · 新行 1' }).click();
  assert.equal(await page.locator('#pr-inline-comment').inputValue(), '');
  await conversation(page);
  assert.match(await page.locator('.pr-thread').textContent(), /旧行 1.*旧版本 C3.*先核对被替换的问候/);
});

test('弹窗撤销预览标明跨身份目标及关闭影响，栈空时保持模态焦点并反馈，pagehide 同步清理', async t => {
  const page = await open(t);
  await command(page, 'git status');
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-undo').getAttribute('title'), /git status.*关闭 PR/);
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-dialog').isHidden(), true);
  await page.locator('#pr-open').click(); await role(page, 'integrator');
  await page.locator('#pr-protection').check();
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-undo').isDisabled(), true);
  assert.match(await page.locator('#pr-feedback').textContent(), /已撤销.*设置分支保护/);
  assert.equal(await page.evaluate(() => document.querySelector('#pr-dialog').contains(document.activeElement)), true);
  await page.locator('#pr-protection').check();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await page.locator('#pr-undo').isDisabled(), true);
});

test('平台元数据操作不覆盖提交重播，保护后的推荐和按钮引导 PR', async t => {
  const page = await open(t);
  await feature(page);
  await create(page); await role(page, 'integrator'); await page.locator('#pr-protection').check();
  await close(page);
  await page.locator('#file-editor').fill('负责人在受保护分支的本地修改\n');
  await command(page, 'git add hello.txt'); await command(page, 'git commit -m "本地修改"');
  assert.equal(await page.locator('#remote-push').isDisabled(), true);
  assert.match(await page.locator('#remote-push').textContent(), /受保护/);
  assert.doesNotMatch(await page.locator('#quick-commands').textContent(), /git push/);
  await page.locator('#pr-open').click(); await page.locator('#pr-protection').uncheck(); await close(page);
  assert.equal(await page.locator('#remote-push').isEnabled(), true);
  await page.locator('#replay').click();
  // commit 的前一帧没有 C4；保护开关的两帧都有 C4，能区分重播是否被元数据操作覆盖。
  assert.equal(await page.locator('#graph .commit-node[aria-label^="C4 "]').count(), 0);
  await page.locator('#replay').click();
});

test('完整 PR 流程：草稿、文件差异、行讨论、修改要求、推送重审、检查、保护和平台合并撤销', async t => {
  const page = await open(t);
  await feature(page); await create(page, true);
  await files(page);
  assert.equal(await page.locator('#pr-start-review').count(), 0);
  await role(page, 'remote'); await review(page);
  assert.equal(await page.locator('#pr-review-approve').count(), 0);
  await role(page, 'local'); await conversation(page);
  await page.getByRole('button', { name: '准备好审核', exact: true }).click();
  await page.getByRole('button', { name: '文件变化（1）', exact: true }).click();
  assert.match(await page.locator('#pr-diff').textContent(), /订单功能/);
  assert.match(await page.locator('#pr-diff').textContent(), /你好，Git/);
  await page.getByRole('button', { name: '提交（1）', exact: true }).click();
  assert.match(await page.locator('.pr-commit').textContent(), /C3.*订单功能/);
  await role(page, 'remote'); await files(page);
  await page.getByRole('button', { name: '评论 hello.txt · 新行 1' }).click();
  await page.locator('#pr-inline-comment').fill('请补订单失败时的处理');
  await page.getByRole('button', { name: '提交讨论' }).click();
  await review(page);
  await page.locator('#pr-review-body').fill('补充边界后再合入');
  await page.locator('#pr-review-changes').check();
  await page.locator('#pr-dialog').screenshot({ path: path.join(scratch, 'pr-review-files.png') });
  await submitReview(page, 'changes');
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单功能与失败处理\n');
  for (const text of ['git add hello.txt', 'git commit -m "补充失败处理"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-gates').textContent(), /要求修改/);
  await page.locator('#pr-reply-1').fill('已补充并自测');
  await page.getByRole('button', { name: '回复 #1', exact: true }).click();
  await page.getByRole('button', { name: '解决讨论', exact: true }).click();
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await page.locator('#pr-protection').check();
  await checkTab(page);
  await page.locator('#pr-run-checks').click();
  await conversation(page);
  assert.equal(await page.locator('#pr-merge').isDisabled(), true);
  await checkTab(page);
  await page.locator('#pr-check-report').fill('模拟订单边界测试失败');
  await page.locator('#pr-check-failure').click();
  await conversation(page);
  assert.equal(await page.locator('#pr-merge').isDisabled(), true);
  await checkTab(page);
  assert.equal(await page.locator('#pr-check-success').count(), 0);
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('修正后重新模拟，订单及关联购物车场景通过');
  await page.locator('#pr-check-success').click();
  await conversation(page);
  assert.equal(await page.locator('#pr-merge').isEnabled(), true);
  const before = await state(page);
  await page.locator('#pr-merge').click();
  const after = await state(page), merged = after.remote.branches.dev;
  assert.equal(after.pullRequests.requests[0].status, 'merged');
  assert.deepEqual(after.remote.commits[merged].parents, ['C2', 'C4']);
  assert.equal(after.branches.dev, before.branches.dev);
  assert.equal(after.tracking.dev, before.tracking.dev);
  await page.locator('#pr-undo').click();
  assert.deepEqual(await state(page), before);
  assert.equal(await page.locator('#pr-merge').isEnabled(), true);
  await page.locator('#pr-merge').click();
  assert.equal((await state(page)).remote.branches.dev, merged);
  await page.getByRole('button', { name: '删除远程来源分支' }).click();
  assert.equal(Object.hasOwn((await state(page)).remote.branches, 'feature-order'), false);
  await page.locator('#pr-undo').click();
  assert.equal(Object.hasOwn((await state(page)).remote.branches, 'feature-order'), true);
  await page.locator('#pr-dialog').screenshot({ path: path.join(scratch, 'pr-review-desktop.png') });
  await close(page);
  assert.match(await page.locator('#terminal .terminal-command').last().textContent(), /平台：/);
});

test('更新来源和目标会过期审批或检查；源分支合入新目标后重新审核才能合并', async t => {
  const page = await open(t);
  await feature(page); await create(page);
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await checks(page);
  assert.equal(await page.locator('#pr-merge').isEnabled(), true);
  await close(page); await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单功能第二版\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-gates').textContent(), /需要至少一位.*尚未完成/);
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await checks(page);
  await close(page); await page.locator('#terminal-local').click();
  await command(page, 'git switch dev');
  await page.locator('#file-select').selectOption('README.md');
  await page.locator('#file-editor').fill('目标分支新增文档\n');
  for (const text of ['git add README.md', 'git commit -m "目标前进"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-gates').textContent(), /来源分支落后.*尚未完成/);
  await close(page);
  for (const text of ['git switch feature-order', 'git merge origin/dev', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await checks(page);
  await page.locator('#pr-merge-strategy').selectOption('rebase');
  assert.match(await page.locator('#pr-gates').textContent(), /不能重放合并提交/);
  await page.locator('#pr-merge-strategy').selectOption('squash');
  assert.equal(await page.locator('#pr-merge').isEnabled(), true);
  await page.locator('#pr-merge').click();
  const current = await state(page);
  assert.equal(current.remote.commits[current.remote.branches.dev].parents.length, 1);
  assert.equal(current.remote.commits[current.remote.branches.dev].tree['hello.txt'], '订单功能第二版\n');
  assert.equal(current.remote.commits[current.remote.branches.dev].tree['README.md'], '目标分支新增文档\n');
});

test('保护拦截三个身份直接 push；普通模式可恢复，PR 与设置随重置撤销恢复', async t => {
  const page = await open(t, { width: 390, height: 844 });
  await feature(page); await create(page, false, '<script>订单审核</script>');
  assert.equal(await page.locator('#pr-request-title script').count(), 0);
  await role(page, 'integrator'); await page.locator('#pr-protection').check();
  await close(page);
  for (const actor of ['local', 'remote', 'integrator']) {
    await page.locator('#terminal-' + actor).click();
    await command(page, 'git switch main');
    await page.locator('#file-editor').fill(actor + ' 不允许直接发布\n');
    await command(page, 'git add hello.txt'); await command(page, 'git commit -m "直接修改"');
    const before = await state(page);
    await command(page, 'git push', false);
    assert.match(await page.locator('.terminal-output').last().textContent(), /受保护/);
    assert.deepEqual((await state(page)).remote, before.remote);
  }
  const original = await state(page);
  await page.locator('#restart').click();
  assert.equal((await state(page)).pullRequests.protected, false);
  assert.equal((await state(page)).pullRequests.requests.length, 0);
  await page.locator('#undo-restart').click();
  assert.deepEqual(await state(page), original);
  await page.locator('#pr-open').click();
  await page.locator('#pr-list button').first().click();
  await role(page, 'remote'); assert.equal(await page.locator('#pr-protection').isDisabled(), true);
  await role(page, 'integrator');
  await page.locator('#pr-protection').uncheck();
  await page.locator('#pr-dialog').screenshot({ path: path.join(scratch, 'pr-review-mobile.png') });
  await files(page);
  assert.equal(await page.locator('#pr-start-review').isVisible(), true);
  const overflow = await page.locator('#pr-dialog').evaluate(dialog => dialog.scrollWidth - dialog.clientWidth);
  assert.ok(overflow <= 1, '手机 PR 工作台不能横向溢出：' + overflow);
  await close(page); await command(page, 'git push');
});

test('PR 创建及编辑草稿可撤销恢复，查看差异与身份切换不执行平台写操作', async t => {
  const page = await open(t);
  await feature(page); await create(page);
  await page.locator('#pr-undo').click();
  assert.equal((await state(page)).pullRequests.requests.length, 0);
  assert.equal(await page.locator('#pr-create-title').inputValue(), '订单功能 PR');
  assert.equal(await page.locator('#pr-create-body').inputValue(), '新增订单功能；需要确认与购物车兼容。');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  const before = await state(page);
  await page.getByRole('button', { name: '文件变化（1）' }).click();
  await role(page, 'remote'); await role(page, 'integrator');
  assert.deepEqual(await state(page), before);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#pr-dialog').isHidden(), true);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-diff').textContent(), /订单功能/);
});

test('创建表单按身份保存，审核草稿按身份与 PR 分开，撤销快照不被后续输入污染', async t => {
  const page = await open(t);
  await feature(page); await create(page);
  await page.locator('#pr-comment-body').fill('作者自己的未发送评论');
  await role(page, 'remote'); await review(page);
  assert.equal(await page.locator('#pr-review-body').inputValue(), '');
  await page.locator('#pr-review-body').fill('审核人的未发送意见');
  await page.locator('#pr-new').click();
  await page.locator('#pr-create-title').fill('审核人创建草稿');
  await role(page, 'local');
  assert.equal(await page.locator('#pr-create-title').inputValue(), '');
  await page.locator('#pr-create-title').fill('另一个目标的 PR');
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /#2/);
  assert.equal(await page.locator('#pr-comment-body').inputValue(), '');
  await page.locator('#pr-comment-body').fill('第二个 PR 的意见');
  await page.locator('#pr-list button').filter({ hasText: '#1 ' }).click();
  assert.equal(await page.locator('#pr-comment-body').inputValue(), '作者自己的未发送评论');
  await role(page, 'remote'); await review(page);
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  await submitReview(page, 'approve');
  await review(page);
  await page.locator('#pr-review-body').fill('审批后才写的内容');
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  assert.equal((await state(page)).pullRequests.requests[0].reviews.length, 0);
  await page.locator('#pr-new').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), '审核人创建草稿');
});
