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
async function openPR(page) {
  if (await page.locator('#repository-browser').isHidden()) await page.locator('#repository-open').click();
  if ((await page.locator('#repo-tab-pr').getAttribute('aria-pressed')) !== 'true') {
    await page.locator('#repo-tab-pr').click();
  }
}
async function create(page, draft = false, title = '订单功能 PR') {
  await openPR(page);
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill(title);
  await page.locator('#pr-create-body').fill('新增订单功能；需要确认与购物车兼容。');
  await page.locator('#pr-create-draft').setChecked(draft);
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
}
const role = (page, actor) => page.locator('#pr-actor').selectOption(actor);
async function openSettings(page) {
  const settings = page.locator('#pr-project-settings');
  if (!(await settings.evaluate(el => el.open))) await page.locator('#pr-settings-summary').click();
}
async function setProtection(page, checked) {
  await openSettings(page);
  await page.locator('#pr-protection').setChecked(checked);
}
const close = page => page.locator('#repository-browser .repo-header').getByRole('button', { name: '关闭仓库浏览', exact: true }).click();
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
  const dialog = page.locator('#repository-browser'), panel = page.locator('#pr-panel'), box = await panel.boundingBox();
  await page.mouse.move(box.x + box.width * .75, box.y + 200);
  await page.mouse.wheel(0, 650);
  await page.waitForFunction(() => document.querySelector('#pr-panel').scrollTop > 0, undefined, { timeout: 1500 });
  await page.mouse.wheel(0, 650);
  await page.waitForFunction(() => {
    const panel = document.querySelector('#pr-panel').getBoundingClientRect();
    const button = document.querySelector('#pr-merge').getBoundingClientRect();
    const top = document.querySelector('.pr-top').getBoundingClientRect();
    return button.top >= top.bottom && button.bottom <= panel.bottom;
  }, undefined, { timeout: 1500 });
  await checkTab(page);
  await page.locator('#pr-run-checks').click();
  await page.waitForFunction(() => {
    const panel = document.querySelector('#pr-panel').getBoundingClientRect();
    const feedback = document.querySelector('#pr-feedback').getBoundingClientRect();
    return feedback.height > 0 && feedback.top >= panel.top - 1 && feedback.bottom <= panel.bottom;
  }, undefined, { timeout: 1500 });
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
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('发布到 main');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.equal(await page.locator('#pr-comment-body').isVisible(), true);
  await role(page, 'integrator'); await setProtection(page, true);
  assert.doesNotMatch(await page.locator('#pr-undo').getAttribute('title'), /MR !2/);
  await close(page);
  const logs = await page.locator('#terminal').textContent();
  assert.match(logs, /MR 平台 · 设置分支保护/);
  await page.locator('#terminal-local').click();
  assert.match(await page.locator('#terminal').textContent(), /MR !2 · 创建 PR/);
});

test('作者可评论和查看检查，模拟测试表单仅向负责人开放且按运行清空', async t => {
  const page = await open(t);
  await feature(page); await create(page);
  await page.locator('#pr-comment-body').fill('只评论，不代表批准');
  await page.getByRole('button', { name: '发表评论' }).click();
  assert.match(await page.locator('.pr-note-comment').textContent(), /只评论，不代表批准/);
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
    assert.match(await page.locator('.pr-pipeline-stages').textContent(), /模拟业务测试.*失败.*旧失败说明/);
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
  await openPR(page); await role(page, 'remote');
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
  await openPR(page);
  assert.match(await page.locator('#pr-undo').getAttribute('title'), /git status.*关闭仓库/);
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#repository-browser').isHidden(), true);
  await openPR(page); await role(page, 'integrator');
  await setProtection(page, true);
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-undo').isDisabled(), true);
  assert.match(await page.locator('#pr-feedback').textContent(), /已撤销.*设置分支保护/);
  assert.equal(await page.evaluate(() => document.querySelector('#repository-browser').contains(document.activeElement)), true);
  await setProtection(page, true);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal(await page.locator('#pr-undo').isDisabled(), true);
});

test('平台元数据操作不覆盖提交重播，保护后的推荐与推送门禁引导 PR', async t => {
  const page = await open(t);
  await feature(page);
  await create(page); await role(page, 'integrator'); await setProtection(page, true);
  await close(page);
  await page.locator('#file-editor').fill('负责人在受保护分支的本地修改\n');
  await command(page, 'git add hello.txt'); await command(page, 'git commit -m "本地修改"');
  assert.equal(await page.locator('#remote-push').count(), 0);
  assert.doesNotMatch(await page.locator('#quick-commands').textContent(), /git push/);
  await command(page, 'git push', false);
  assert.match(await page.locator('#terminal .terminal-output').last().textContent(), /保护/);
  await openPR(page); await setProtection(page, false); await close(page);
  assert.match(await page.locator('#quick-commands').textContent(), /git push/);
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
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-files.png') });
  await submitReview(page, 'changes');
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单功能与失败处理\n');
  for (const text of ['git add hello.txt', 'git commit -m "补充失败处理"', 'git push']) await command(page, text);
  await openPR(page);
  assert.match(await page.locator('#pr-gates').textContent(), /要求修改/);
  await page.locator('#pr-reply-1').fill('已补充并自测');
  await page.getByRole('button', { name: '回复 #1', exact: true }).click();
  await page.getByRole('button', { name: '解决讨论', exact: true }).click();
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await setProtection(page, true);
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
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-desktop.png') });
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
  await openPR(page);
  assert.match(await page.locator('#pr-gates').textContent(), /需要至少一位.*尚未完成/);
  await role(page, 'remote'); await review(page); await submitReview(page, 'approve');
  await role(page, 'integrator'); await checks(page);
  await close(page); await page.locator('#terminal-local').click();
  await command(page, 'git switch dev');
  await page.locator('#file-select').selectOption('README.md');
  await page.locator('#file-editor').fill('目标分支新增文档\n');
  for (const text of ['git add README.md', 'git commit -m "目标前进"', 'git push']) await command(page, text);
  await openPR(page);
  assert.match(await page.locator('#pr-gates').textContent(), /来源分支落后.*尚未完成/);
  await close(page);
  for (const text of ['git switch feature-order', 'git merge origin/dev', 'git push']) await command(page, text);
  await openPR(page);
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
  await role(page, 'integrator'); await setProtection(page, true);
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
  await openPR(page);
  await page.locator('#pr-back').click();
  const listOverflow = await page.locator('#pr-panel').evaluate(panel => panel.scrollWidth - panel.clientWidth);
  assert.ok(listOverflow <= 1, '手机 PR 列表页不能横向溢出：' + listOverflow);
  await page.locator('#pr-list button').first().click();
  await role(page, 'remote'); await openSettings(page); assert.equal(await page.locator('#pr-protection').isDisabled(), true);
  await role(page, 'integrator');
  await setProtection(page, false);
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-mobile.png') });
  const overviewOverflow = await page.locator('#pr-panel').evaluate(panel => panel.scrollWidth - panel.clientWidth);
  assert.ok(overviewOverflow <= 1, '手机 PR 概览页不能横向溢出：' + overviewOverflow);
  await checkTab(page);
  const checksOverflow = await page.locator('#pr-panel').evaluate(panel => panel.scrollWidth - panel.clientWidth);
  assert.ok(checksOverflow <= 1, '手机 PR 流水线页不能横向溢出：' + checksOverflow);
  await files(page);
  assert.equal(await page.locator('#pr-start-review').isVisible(), true);
  const overflow = await page.locator('#pr-panel').evaluate(panel => panel.scrollWidth - panel.clientWidth);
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
  assert.equal(await page.locator('#repository-browser').isHidden(), true);
  await openPR(page);
  assert.match(await page.locator('#pr-diff').textContent(), /订单功能/);
});

test('创建表单按身份与分支组合隔离保存，审核草稿按身份与 PR 分开，撤销快照不被后续输入污染', async t => {
  const page = await open(t);
  await feature(page);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-other');
  await page.locator('#file-editor').fill('独立分支改动\n');
  for (const text of ['git add hello.txt', 'git commit -m "独立分支提交"', 'git push -u origin feature-other']) await command(page, text);
  await create(page);
  await page.locator('#pr-comment-body').fill('作者自己的未发送评论');
  await role(page, 'remote'); await review(page);
  assert.equal(await page.locator('#pr-review-body').inputValue(), '');
  await page.locator('#pr-review-body').fill('审核人的未发送意见');
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-other');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('审核人创建草稿');
  await role(page, 'local');
  assert.notEqual(await page.locator('#pr-create-title').inputValue(), '审核人创建草稿');
  await page.locator('#pr-change-branches').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('另一个目标的 PR');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /!2/);
  assert.equal(await page.locator('#pr-comment-body').inputValue(), '');
  await page.locator('#pr-comment-body').fill('第二个 PR 的意见');
  await page.locator('#pr-back').click();
  await page.locator('#pr-list button').filter({ hasText: '!1 ' }).click();
  assert.equal(await page.locator('#pr-comment-body').inputValue(), '作者自己的未发送评论');
  await role(page, 'remote'); await review(page);
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  await submitReview(page, 'approve');
  await review(page);
  await page.locator('#pr-review-body').fill('审批后才写的内容');
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  assert.equal((await state(page)).pullRequests.requests[0].reviews.length, 0);
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-compare-continue').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), '审核人创建草稿');
});

test('GitLab 发起页实时差异预览、审核人侧边栏、概览快捷批准、自动删除来源分支与列表筛选', async t => {
  const page = await open(t);
  await feature(page);
  await openPR(page);
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /开放 0.*待我审核 0.*已合并 0.*已关闭 0.*全部 0/);
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  assert.match(await page.locator('#pr-create-summary').textContent(), /1 个提交.*1 个文件.*\+1 −4.*dev/);
  await page.locator('#pr-compare-continue').click();
  assert.match(await page.locator('#pr-create-preview').textContent(), /订单功能/);
  await page.locator('#pr-create-preview').getByRole('button', { name: '提交（1）' }).click();
  assert.match(await page.locator('#pr-create-preview').textContent(), /C3.*订单功能/);
  await page.locator('#pr-create-preview').getByRole('button', { name: '文件变化（1）' }).click();
  await page.locator('#pr-create-title').fill('feat: 订单提交校验');
  await page.locator('#pr-create-body').fill('新增订单核心改动，已自测通过。');
  await page.locator('#pr-pick-reviewer-remote').check();
  await page.locator('#pr-pick-reviewer-integrator').check();
  await page.locator('#pr-create-delete-source').check();
  await page.locator('#pr-create-squash').check();
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-create.png') });
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());

  const sidebar = page.locator('.pr-meta-sidebar');
  assert.match(await sidebar.textContent(), /发起人.*我的本地/);
  assert.match(await sidebar.textContent(), /模拟协作者.*待审核/);
  assert.match(await sidebar.textContent(), /合并负责人.*待审核/);
  assert.match(await sidebar.textContent(), /\+1−4|\+1 −4/);

  // 概览页跳转文件变化审核并提交仅评论，区分普通评论与审核评论
  await role(page, 'remote');
  await page.locator('#pr-go-review').click();
  assert.equal(await page.locator('#pr-review-form').isVisible(), true);
  await page.locator('#pr-review-body').fill('整体结构清晰，先留一条审核意见');
  await submitReview(page, 'comment');
  assert.match(await page.locator('.pr-review-comment').textContent(), /审核评论.*整体结构清晰/);

  // 概览页直接快捷批准；已批准当前版本后按钮置灰为“已批准”防止重复提交，切换未审批身份仍可点击
  await page.locator('#pr-quick-approve').click();
  assert.match(await sidebar.textContent(), /模拟协作者.*已批准/);
  assert.equal(await page.locator('#pr-quick-approve').textContent(), '已批准');
  assert.equal(await page.locator('#pr-quick-approve').isDisabled(), true);

  // 负责人触发模拟流水线并查看两阶段卡片
  await role(page, 'integrator');
  assert.equal(await page.locator('#pr-quick-approve').textContent(), '批准');
  assert.equal(await page.locator('#pr-quick-approve').isDisabled(), false);
  assert.equal(await page.locator('#pr-merge-strategy').inputValue(), 'squash');
  assert.equal(await page.locator('#pr-merge-delete-source').isChecked(), true);
  await checkTab(page);
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('订单核心流程与回滚场景全部通过');
  await page.locator('#pr-check-success').click();
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-pipeline.png') });

  // 非负责人看到完整收口提示，不出现合并按钮
  await conversation(page);
  await role(page, 'local');
  assert.match(await page.locator('.pr-merge-widget').textContent(), /全部合并条件已满足，等待合并负责人执行合并/);
  assert.equal(await page.locator('#pr-merge').count(), 0);

  // 负责人视角截图并执行合并，自动清理远程来源分支
  await role(page, 'integrator');
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-overview.png') });
  await page.locator('#pr-merge').click();
  const after = await state(page);
  assert.equal(after.pullRequests.requests[0].status, 'merged');
  assert.equal(after.pullRequests.requests[0].merged.strategy, 'squash');
  assert.equal(Object.hasOwn(after.remote.branches, 'feature-order'), false);

  // 返回列表页按状态标签筛选
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /开放 0.*已合并 1/);
  await page.locator('.pr-filter-tabs').getByRole('button', { name: /已合并 1/ }).click();
  assert.match(await page.locator('#pr-list .pr-list-row').textContent(), /feat: 订单提交校验.*压缩合并/);
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'pr-review-list.png') });
});

test('草稿关闭与外部合入后徽章不再显示为草稿；侧边栏可动态调整审核人', async t => {
  const page = await open(t);
  await feature(page);
  await create(page, true, '草稿状态校验 PR');
  assert.equal(await page.locator('.pr-meta .pr-status.draft').count(), 1);

  // 在侧边栏调整审核人
  await page.locator('.pr-side-edit summary').click();
  await page.locator('.pr-side-edit input[value="remote"]').check();
  await page.locator('.pr-side-edit').getByRole('button', { name: '保存审核人' }).click();
  assert.match(await page.locator('.pr-meta-sidebar').textContent(), /模拟协作者.*待审核/);

  // 关闭草稿后，徽章应显示已关闭而非草稿
  await page.getByRole('button', { name: '关闭 PR', exact: true }).click();
  assert.equal(await page.locator('.pr-meta .pr-status.closed').count(), 1);
  assert.equal(await page.locator('.pr-meta .pr-status.draft').count(), 0);
  await page.locator('#pr-back').click();
  await page.locator('.pr-filter-tabs').getByRole('button', { name: /已关闭 1/ }).click();
  assert.equal(await page.locator('#pr-list .pr-status.closed').count(), 1);
  assert.equal(await page.locator('#pr-list .pr-status.draft').count(), 0);

  // 重开后外部合并，徽章应显示已合并而非草稿
  await page.locator('#pr-list button').first().click();
  await page.getByRole('button', { name: '重新打开', exact: true }).click();
  assert.equal(await page.locator('.pr-meta .pr-status.draft').count(), 1);
  await close(page);
  for (const text of ['git switch dev', 'git merge --no-ff feature-order', 'git push']) await command(page, text);
  await openPR(page);
  assert.equal(await page.locator('.pr-meta .pr-status.merged').count(), 1);
  assert.equal(await page.locator('.pr-meta .pr-status.draft').count(), 0);
});

test('审核复查项：列表显式标出要求修改、侧边栏区分指派与历史、删分支后禁重开、独立流水线、焦点与去重计算', async t => {
  const page = await open(t);
  await feature(page);
  await openPR(page);
  await page.locator('#pr-new').click();

  // 1. 发起页切换分支只触发一次 preview 计算，不因 input+change 重复计算
  await page.evaluate(() => {
    window.__counts = { preview: 0, inspect: 0 };
    const proto = window.GitPullRequests.Platform.prototype;
    const origPreview = proto.preview;
    const origInspect = proto.inspect;
    proto.preview = function (...args) { window.__counts.preview++; return origPreview.apply(this, args); };
    proto.inspect = function (...args) { window.__counts.inspect++; return origInspect.apply(this, args); };
  });
  await page.locator('#pr-target').selectOption('main');
  assert.equal(await page.evaluate(() => window.__counts.preview), 1, '切换目标分支只应触发一次 preview');
  await page.locator('#pr-target').selectOption('dev');
  assert.equal(await page.evaluate(() => window.__counts.preview), 2);

  // 2. 点击比较分支并继续进入填单步，用 Enter 提交创建后焦点留在弹窗内（不落回 BODY）
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('订单审核复查 PR');
  await page.locator('#pr-pick-reviewer-remote').check();
  await page.locator('#pr-pick-reviewer-integrator').check();
  await page.locator('#pr-create-title').press('Enter');
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
  assert.equal(await page.evaluate(() => document.querySelector('#repository-browser').contains(document.activeElement)), true, 'Enter 提交创建后焦点必须留在弹窗内');
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'BODY');

  // 3. 一人要求修改 + 另一人批准 + CI 通过时，列表也必须显示「要求修改」且批准不高亮绿标
  await role(page, 'remote');
  await review(page);
  await page.locator('#pr-review-body').fill('需要补错误分支');
  await submitReview(page, 'changes');
  await role(page, 'integrator');
  await page.locator('#pr-quick-approve').click();
  await checkTab(page);
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('模拟测试通过');
  await page.locator('#pr-check-success').click();
  assert.equal(await page.locator('.pr-stage-arrow').count(), 0, '独立检查不应使用串行箭头');
  assert.match(await page.locator('.pr-pipeline-stages').textContent(), /自动检查 · 预合并与冲突标记.*手动模拟 · 模拟业务测试/);
  await conversation(page);
  assert.equal(await page.locator('#pr-merge').isDisabled(), true);

  // 4. 取消已审核人的指派后，侧边栏区分「审核人」与「其他已参与审核」，并与列表一致
  await page.locator('.pr-side-edit summary').click();
  await page.locator('.pr-side-edit input[value="remote"]').uncheck();
  await page.locator('.pr-side-edit').getByRole('button', { name: '保存审核人' }).click();
  assert.deepEqual(
    (await page.locator('.pr-side-assigned .pr-side-reviewer').allTextContents()).map(text => text.includes('模拟协作者')),
    [false]
  );
  assert.match(await page.locator('.pr-side-history').textContent(), /其他已参与审核.*模拟协作者.*要求修改/);

  // 5. 返回列表焦点不落回 BODY，再按 Tab 仍留在弹窗内；且每条 PR 只计算一次 inspect
  await page.evaluate(() => { window.__counts.inspect = 0; });
  await page.locator('#pr-back').click();
  assert.equal(await page.evaluate(() => document.querySelector('#repository-browser').contains(document.activeElement)), true, '返回列表后焦点必须留在弹窗内');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.querySelector('#repository-browser').contains(document.activeElement)), true, '返回列表按 Tab 后焦点仍应在弹窗内');
  assert.equal(await page.evaluate(() => window.__counts.inspect), 1, '列表渲染单条开放 PR 只应计算一次 inspect');

  const row = page.locator('#pr-list .pr-list-row').first();
  assert.match(await row.textContent(), /要求修改/);
  assert.doesNotMatch(await row.locator('.pr-list-meta').textContent(), /模拟协作者/);
  assert.equal(await row.locator('.pr-mini-pill.success').count(), 0, '存在要求修改时批准标签不能亮绿');

  // 6. 创建同源 MR !2 并关闭；MR !1 解除阻断并合并删除来源分支后，已关闭的 MR !2 不再提供重开且提示分支已删除
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('同源发布到 main');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /!2/);
  await page.getByRole('button', { name: '关闭 PR', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: '重新打开', exact: true }).count(), 1);
  assert.match(await page.locator('.pr-merge-widget').textContent(), /远程来源分支与提交仍保留/);

  await page.locator('#pr-back').click();
  await page.locator('#pr-list button').filter({ hasText: '!1 ' }).click();
  await role(page, 'remote');
  await page.locator('#pr-quick-approve').click();
  await role(page, 'integrator');
  await page.locator('#pr-merge-delete-source').check();
  await page.locator('#pr-merge').click();

  await page.locator('#pr-back').click();
  await page.locator('.pr-filter-tabs').getByRole('button', { name: /已关闭 1/ }).click();
  await page.locator('#pr-list button').filter({ hasText: '!2 ' }).click();
  assert.equal(await page.getByRole('button', { name: '重新打开', exact: true }).count(), 0, '远程来源分支已删除时不应提供重新打开按钮');
  assert.match(await page.locator('.pr-merge-widget').textContent(), /远程来源分支 feature-order 已删除，无法重新打开/);
});

test('统一代码仓库平台：代码页推送横幅一键发起 MR、MR 跳代码页浏览远程分支、顶栏身份跨页签联动', async t => {
  const page = await open(t);
  assert.equal(await page.locator('#pr-open').count(), 0, '顶栏应合并为单一代码仓库入口');
  assert.equal(await page.locator('#repository-open').textContent(), '代码仓库');
  await feature(page);
  await page.locator('#repository-open').click();

  // 默认进入代码页，看到 GitLab 风格推送提示横幅
  assert.equal(await page.locator('#repo-tab-code').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#repo-mr-banner').textContent(), /远程分支 feature-order 领先 dev 1 个提交/);
  await page.locator('#repository-browser').screenshot({ path: path.join(scratch, 'repo-unified-code.png') });

  // 点击横幅「发起合并请求」直接预填来源和目标并进入发起页
  await page.locator('#repo-banner-create-pr').click();
  assert.equal(await page.locator('#repo-tab-pr').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#pr-source').inputValue(), 'feature-order');
  assert.equal(await page.locator('#pr-target').inputValue(), 'dev');
  await page.locator('#pr-create-title').fill('统一平台发起的 PR');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /统一平台发起的 PR !1/);
  assert.match(await page.locator('#repository-open').textContent(), /代码仓库（1 开放）/);

  // 顶栏切换身份同时更新仓库视角徽章
  await role(page, 'remote');
  assert.match(await page.locator('#repository-browser .repo-badge').textContent(), /协作者视角/);

  // 从 MR 详情页点击「浏览分支代码」直达代码页的远程 feature-order 分支
  await page.locator('#pr-view-code').click();
  assert.equal(await page.locator('#repo-tab-code').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#repository-source').inputValue(), 'remote');
  assert.equal(await page.locator('#repository-branch').inputValue(), 'branch:feature-order');
  assert.match(await page.locator('#repo-mr-banner').textContent(), /开放合并请求 !1：统一平台发起的 PR/);

  // 从代码页横幅点「查看合并请求」回到 MR !1 详情
  await page.locator('#repo-banner-open-pr').click();
  assert.equal(await page.locator('#repo-tab-pr').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
});

test('T1.2：P3 横幅优先当前分支与多 MR 选择、P5 开放计数与待我审核筛选、终端 push 快捷入口及模拟栏', async t => {
  const page = await open(t, { width: 390, height: 844 });
  // 推送分支 A 与分支 B，检查终端 push 快捷入口且不污染历史复制
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-a');
  await page.locator('#file-editor').fill('A 功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "A 功能"', 'git push -u origin feature-a']) await command(page, text);
  assert.match(await page.locator('.terminal-mr-shortcut').last().textContent(), /为 feature-a 创建合并请求（→ dev）/);

  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-b');
  await page.locator('#file-editor').fill('B 功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "B 功能"', 'git push -u origin feature-b']) await command(page, text);
  const shortcut = page.locator('.terminal-mr-shortcut button[data-mr-shortcut="create"]').last();
  assert.match(await shortcut.textContent(), /为 feature-b 创建合并请求（→ dev）/);

  // 确认纯文本历史复制未被终端按钮文案污染
  const copied = await page.evaluate(async () => {
    let text = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { text = value; } } });
    document.querySelector('#terminal-history-copy').click();
    await new Promise(resolve => setTimeout(resolve, 20));
    return text;
  });
  assert.ok(copied.includes('git push -u origin feature-b'));
  assert.doesNotMatch(copied, /创建合并请求（→ dev）/);

  // 点击终端 push 快捷按钮直接预填 feature-b -> dev 并创建草稿 MR !1（指派 remote 与 integrator）
  await shortcut.click();
  assert.equal(await page.locator('#pr-source').inputValue(), 'feature-b');
  assert.equal(await page.locator('#pr-target').inputValue(), 'dev');
  await page.locator('#pr-create-title').fill('B 功能草稿');
  await page.locator('#pr-create-draft').check();
  await page.locator('#pr-pick-reviewer-remote').check();
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /B 功能草稿 !1/);
  assert.match(await page.locator('#repository-open').textContent(), /代码仓库（1 开放）/);
  assert.doesNotMatch(await page.locator('#repository-open').textContent(), /待审/);

  // P3：从 !1 点「浏览分支代码」查看 feature-b，横幅必须显示 feature-b 的 !1，而非 feature-a
  await page.locator('#pr-view-code').click();
  assert.match(await page.locator('#repo-mr-banner').textContent(), /开放合并请求 !1：Draft: B 功能草稿/);
  assert.doesNotMatch(await page.locator('#repo-mr-banner').textContent(), /feature-a/);

  // 同源多目标创建 !2 后，浏览 feature-b 时横幅同时给出 !1 与 !2 可选按钮
  await openPR(page);
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-b');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('B 同步到 main');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /!2/);
  await page.locator('#pr-view-code').click();
  assert.match(await page.locator('#repo-mr-banner').textContent(), /当前分支 feature-b 已有 2 条开放合并请求/);
  await page.locator('#repo-mr-banner').getByRole('button', { name: '查看 !1（→ dev）' }).click();
  assert.match(await page.locator('#pr-request-title').textContent(), /B 功能草稿 !1/);

  // P5：草稿阶段 remote 的「待我审核」为 0；标记就绪后变为 1（作者仍为 0）；要求修改后变为 0；推送使旧批准失效后重新计入
  await page.locator('#pr-back').click();
  await role(page, 'remote');
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);
  await role(page, 'local');
  await page.locator('#pr-list button').filter({ hasText: '!1 ' }).click();
  await page.getByRole('button', { name: '准备好审核', exact: true }).click();
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);
  await role(page, 'remote');
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 1/);
  await page.locator('.pr-filter-tabs').getByRole('button', { name: '待我审核 1' }).click();
  assert.equal(await page.locator('#pr-list .pr-list-row').count(), 1);
  await page.locator('#pr-list .pr-list-row').first().click();
  await review(page);
  await page.locator('#pr-review-body').fill('请补说明');
  await submitReview(page, 'changes');
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);
  // 批准后再推送新提交，旧批准失效，待我审核重新变为 1
  await page.locator('.pr-filter-tabs').getByRole('button', { name: /开放 2/ }).click();
  await page.locator('#pr-list button').filter({ hasText: '!1 ' }).click();
  await page.locator('#pr-quick-approve').click();
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);

  // 手机端 390px 模拟栏与展开项目设置均不横向溢出
  await openSettings(page);
  const simOverflow = await page.locator('#repository-browser').evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(simOverflow <= 1, '手机端模拟栏展开项目设置后不能横向溢出：' + simOverflow);

  // 关闭弹窗由作者向 feature-b 补推提交，检查终端出现查看 !1/!2 快捷入口且 remote 待我审核恢复为 1
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('B 功能修订\n');
  for (const text of ['git add hello.txt', 'git commit -m "B 修订"', 'git push']) await command(page, text);
  assert.match(await page.locator('.terminal-mr-shortcut').last().textContent(), /查看 !1（→ dev）.*查看 !2（→ main）/);
  await page.locator('.terminal-mr-shortcut').last().getByRole('button', { name: '查看 !1（→ dev）' }).click();
  assert.match(await page.locator('#pr-request-title').textContent(), /B 功能草稿 !1/);
  await page.locator('#pr-back').click();
  await role(page, 'remote');
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 1/);
});

test('T1.2 返修回归（A1-01/A1-02）：要求修改后补推重新进入待审队列、旧终端入口目标删除后安全拦截', async t => {
  const page = await open(t, { width: 390, height: 844 });
  await feature(page);

  // A1-01：remote 在 C3 要求修改后待办为 0；作者补推 C4 后重新计入待办为 1，同时保留旧修改要求门禁；重新审核后归 0
  await openPR(page);
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('补推复审队列验证');
  await page.locator('#pr-pick-reviewer-remote').check();
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
  await page.locator('#pr-back').click();
  await role(page, 'remote');
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 1/);
  await page.locator('#pr-list .pr-list-row').first().click();
  await review(page);
  await page.locator('#pr-review-body').fill('C3 缺少边界说明');
  await submitReview(page, 'changes');
  assert.match(await page.locator('#pr-gates').textContent(), /要求修改/);
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);
  await page.locator('.pr-filter-tabs').getByRole('button', { name: '待我审核 0' }).click();
  assert.equal(await page.locator('#pr-list .pr-list-row').count(), 0);

  // 作者直接补推 C4（remote 未先批准）
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('补齐 C4 边界说明\n');
  for (const text of ['git add hello.txt', 'git commit -m "补齐边界说明"', 'git push']) await command(page, text);
  await openPR(page);
  await role(page, 'remote');
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 1/);
  await page.locator('.pr-filter-tabs').getByRole('button', { name: '待我审核 1' }).click();
  assert.equal(await page.locator('#pr-list .pr-list-row').count(), 1);
  assert.match(await page.locator('#pr-list .pr-list-row').first().textContent(), /!1.*要求修改/);
  await page.locator('#pr-list .pr-list-row').first().click();
  assert.match(await page.locator('#pr-gates').textContent(), /要求修改/);
  // remote 重新审核 C4（批准）后待办归 0
  await page.locator('#pr-quick-approve').click();
  await page.locator('#pr-back').click();
  assert.match(await page.locator('.pr-filter-tabs').textContent(), /待我审核 0/);

  // A1-02（T1.2）：删除远程 dev 后再点旧终端「为分支创建（→ dev）」快捷按钮，不得改选排序首项 aaa
  await close(page);
  await page.locator('#terminal-local').click();
  await command(page, 'git switch dev');
  await command(page, 'git switch -c aaa');
  await page.locator('#file-editor').fill('干扰分支 aaa\n');
  for (const text of ['git add hello.txt', 'git commit -m "aaa 提交"', 'git push -u origin aaa']) await command(page, text);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-stale-target');
  await page.locator('#file-editor').fill('待删目标测试\n');
  for (const text of ['git add hello.txt', 'git commit -m "待删目标提交"', 'git push -u origin feature-stale-target']) await command(page, text);
  const oldBtn = page.locator('.terminal-mr-shortcut').last().getByRole('button', { name: /为 feature-stale-target 创建合并请求（→ dev）/ });
  assert.equal(await oldBtn.isVisible(), true);
  await command(page, 'git push origin --delete dev');
  const nextIdBefore = (await state(page)).pullRequests.nextId;
  const reqCountBefore = (await state(page)).pullRequests.requests.length;
  await oldBtn.click();
  assert.equal(await page.locator('#pr-list').isVisible(), true);
  assert.equal(await page.locator('#pr-create-form').isHidden(), true);
  assert.equal(await page.locator('#pr-create-compare').isHidden(), true);
  assert.match(await page.locator('#pr-feedback').textContent(), /远程目标分支 dev 已不存在/);
  assert.equal((await state(page)).pullRequests.nextId, nextIdBefore);
  assert.equal((await state(page)).pullRequests.requests.length, reqCountBefore);
});

test('T1.2 返修回归（A1-03/A1-04）：390px 长分支终端不溢出、1200 字长撤销命令不挤扁代码与 MR 工作区', async t => {
  const page = await open(t, { width: 390, height: 844 });
  const longBranch = 'f' + 'x'.repeat(55);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c ' + longBranch);
  await page.locator('#file-editor').fill('长分支内容\n');
  for (const text of ['git add hello.txt', 'git commit -m "长分支提交"', 'git push -u origin ' + longBranch]) await command(page, text);

  // A1-03（T1.2）：#terminal 内部滚动宽差 <= 1px，快捷按钮完整可读可点击
  const terminalOverflow = await page.locator('#terminal').evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(terminalOverflow <= 1, '390px 推送 56 字符分支后 #terminal 不能横向溢出：' + terminalOverflow);
  const longBtn = page.locator('.terminal-mr-shortcut').last().locator('.terminal-mr-btn');
  assert.equal(await longBtn.isVisible(), true);
  assert.match(await longBtn.textContent(), new RegExp(longBranch));
  await longBtn.click();
  assert.equal(await page.locator('#pr-create-form').isVisible(), true);
  assert.equal(await page.locator('#pr-source').inputValue(), longBranch);
  await page.getByRole('button', { name: '← 返回列表' }).click();
  await close(page);

  // A1-04：用 1200 个「修」提交后再打开代码仓库与 MR，两工作区高度均保持可浏览可操作，且保留完整撤销与关窗提示
  const longMsg = '修'.repeat(1200);
  await page.locator('#file-editor').fill('超长提交消息测试\n');
  await command(page, 'git add hello.txt');
  await command(page, 'git commit -m "' + longMsg + '"');
  const headBeforeUndo = (await state(page)).branches[longBranch];

  await page.locator('#repository-open').click();
  await page.locator('#repository-browser').waitFor({ state: 'visible' });
  await page.locator('#repo-tab-code').click();
  const codeMetrics = await page.evaluate(() => {
    const dialog = document.querySelector('#repository-browser');
    const simBar = document.querySelector('#repo-sim-bar');
    const codePanel = document.querySelector('.repo-code-panel');
    return {
      dialogOverflow: dialog.scrollWidth - dialog.clientWidth,
      simHeight: simBar.getBoundingClientRect().height,
      codeHeight: codePanel.getBoundingClientRect().height
    };
  });
  assert.ok(codeMetrics.dialogOverflow <= 1, '长撤销命令下弹窗不能横向溢出：' + codeMetrics.dialogOverflow);
  assert.ok(codeMetrics.codeHeight >= 250, '长撤销命令下代码工作区高度不能归零：' + codeMetrics.codeHeight);
  assert.equal(await page.locator('#pr-undo-close-note').isVisible(), true);
  const fullUndoTitle = await page.locator('#pr-undo').getAttribute('title');
  assert.ok(fullUndoTitle.includes(longMsg), '完整撤销命令须保留在撤销提示中');
  assert.match(fullUndoTitle, /撤销后将关闭仓库窗口/);
  assert.ok((await page.locator('#pr-undo-preview').textContent()).includes(longMsg));
  // 代码区真实可操作（点击打开 hello.txt）
  await page.locator('.repo-file-list').getByRole('button', { name: 'hello.txt' }).click();
  assert.match(await page.locator('.repo-code').textContent(), /超长提交消息测试/);

  // 切换至 MR 工作区，确认高度充足且可操作、横向无溢出
  await page.locator('#repo-tab-pr').click();
  const prMetrics = await page.evaluate(() => {
    const prPanel = document.querySelector('#pr-panel');
    return {
      prHeight: prPanel.getBoundingClientRect().height,
      prOverflow: prPanel.scrollWidth - prPanel.clientWidth
    };
  });
  assert.ok(prMetrics.prHeight >= 250, '长撤销命令下 MR 工作区高度不能归零：' + prMetrics.prHeight);
  assert.ok(prMetrics.prOverflow <= 1, '长撤销命令下 MR 工作区不能横向溢出：' + prMetrics.prOverflow);
  assert.equal(await page.locator('#pr-new').isVisible(), true);

  // 点击撤销上一步正常回滚提交并关闭仓库弹窗
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#repository-browser').isHidden(), true);
  assert.notEqual((await state(page)).branches[longBranch], headBeforeUndo);
});

test('T1.2 第 3 轮返修回归（A2-01）：390px 代码页同源双目标横幅长目标完整换行且两按钮均可直达详情', async t => {
  const page = await open(t, { width: 390, height: 844 });
  const longTarget = 'f' + 'x'.repeat(55);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c ' + longTarget);
  await command(page, 'git push -u origin ' + longTarget);
  await feature(page);

  // 为 feature-order 创建指向 dev（!1）和 56 字符长目标（!2）两条开放 MR
  await create(page, false, 'Order');
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption(longTarget);
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('Second');
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /Second !2/);

  // 从 !2 点击「浏览分支代码」，核实 #repo-mr-banner 与 .repo-code-panel 宽差均 <= 1px 且两按钮完整可读无右裁
  await page.locator('#pr-view-code').click();
  assert.equal(await page.locator('#repository-branch').inputValue(), 'branch:feature-order');
  const metrics = await page.evaluate(() => {
    const banner = document.querySelector('#repo-mr-banner');
    const codePanel = document.querySelector('.repo-code-panel');
    const buttons = [...banner.querySelectorAll('.repo-mr-banner-actions .button')];
    const panelRight = codePanel.getBoundingClientRect().right;
    return {
      bannerOverflow: banner.scrollWidth - banner.clientWidth,
      panelOverflow: codePanel.scrollWidth - codePanel.clientWidth,
      buttonTexts: buttons.map(b => b.textContent),
      maxButtonRightDelta: Math.max(...buttons.map(b => b.getBoundingClientRect().right - panelRight))
    };
  });
  assert.ok(metrics.bannerOverflow <= 1, '390px 多目标横幅不能横向溢出：' + metrics.bannerOverflow);
  assert.ok(metrics.panelOverflow <= 1, '390px 代码工作区不能横向溢出：' + metrics.panelOverflow);
  assert.ok(metrics.maxButtonRightDelta <= 1, '长目标按钮右边缘不能超出代码区：' + metrics.maxButtonRightDelta);
  assert.deepEqual(metrics.buttonTexts, ['查看 !1（→ dev）', '查看 !2（→ ' + longTarget + '）']);

  // 两个按钮分别可直达对应可见详情 !2 与 !1
  await page.locator('#repo-mr-banner').getByRole('button', { name: '查看 !2（→ ' + longTarget + '）' }).click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /Second !2/);
  await page.locator('#pr-view-code').click();
  await page.locator('#repo-mr-banner').getByRole('button', { name: '查看 !1（→ dev）' }).click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /Order !1/);
});

test('T1.3：两步创建流、P2 跨分支草稿与删分支选项隔离、P4 无效比较禁提交、自动标题与 Draft 联动', async t => {
  const page = await open(t, { width: 390, height: 844 });
  // 推送两个功能分支 feature-a 与 feature-b
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-a');
  await page.locator('#file-editor').fill('A 搜索功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "实现 A 搜索"', 'git push -u origin feature-a']) await command(page, text);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-b');
  await page.locator('#file-editor').fill('B 导出功能\n');
  for (const text of ['git add hello.txt', 'git commit -m "实现 B 导出"', 'git push -u origin feature-b']) await command(page, text);

  // P4：列表入口先进入 Step 1 比较分支，无效组合（dev -> main 无新增提交、同分支）禁用继续按钮且不占 MR 编号
  await openPR(page);
  await page.locator('#pr-new').click();
  assert.equal(await page.locator('#pr-create-compare').isVisible(), true);
  assert.equal(await page.locator('#pr-create-form').isHidden(), true);
  await page.locator('#pr-source').selectOption('dev');
  await page.locator('#pr-target').selectOption('main');
  assert.equal(await page.locator('#pr-compare-continue').isDisabled(), true);
  assert.equal((await state(page)).pullRequests.nextId, 1);

  // P2：从代码页横幅进入 feature-a -> dev 直达 Step 2，自动预填标题，手改标题并勾选自动删分支与草稿
  await page.locator('#repo-tab-code').click();
  await page.locator('#repository-source').selectOption('remote');
  await page.locator('#repository-branch').selectOption('branch:feature-a');
  await page.locator('#repo-banner-create-pr').click();
  assert.equal(await page.locator('#pr-create-form').isVisible(), true);
  assert.equal(await page.locator('#pr-create-title').inputValue(), '实现 A 搜索');
  await page.locator('#pr-create-title').fill('自定义 A 标题');
  await page.locator('#pr-create-draft').check();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Draft: 自定义 A 标题');
  await page.locator('#pr-create-delete-source').check();

  // 确认手机端提交按钮排在合并选项与变更预览下方且无横向溢出
  const layout = await page.evaluate(() => {
    const del = document.querySelector('#pr-create-delete-source').getBoundingClientRect().bottom;
    const preview = document.querySelector('#pr-create-preview').getBoundingClientRect().top;
    const submit = document.querySelector('#pr-create-submit').getBoundingClientRect().top;
    const panel = document.querySelector('#pr-panel');
    return { del, preview, submit, overflow: panel.scrollWidth - panel.clientWidth };
  });
  assert.ok(layout.submit > layout.del, '提交按钮应位于自动删分支选项之后');
  assert.ok(layout.submit > layout.preview, '提交按钮应位于变更预览之后');
  assert.ok(layout.overflow <= 1, '手机端填单页不能横向溢出：' + layout.overflow);

  // 切回代码页选 feature-b 再点横幅进入：不得继承 A 的标题、草稿和自动删除选项
  await page.locator('#repo-tab-code').click();
  await page.locator('#repository-branch').selectOption('branch:feature-b');
  await page.locator('#repo-banner-create-pr').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), '实现 B 导出');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), false);
  assert.equal(await page.locator('#pr-create-delete-source').isChecked(), false);

  // 仅填 Draft: 前缀时禁用提交且 Enter 不产生失败提交或污染撤销栈
  const undoBefore = await page.locator('#pr-undo').getAttribute('title');
  await page.locator('#pr-create-title').fill('Draft: ');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), true);
  assert.equal(await page.locator('#pr-create-submit').isDisabled(), true);
  await page.locator('#pr-create-title').press('Enter');
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoBefore);
  assert.equal((await state(page)).pullRequests.requests.length, 0);

  // 回到 feature-a -> dev 恢复 A 的原草稿和删分支勾选，并成功创建 !1（随后标记就绪自动去 Draft: 前缀）
  await page.locator('#pr-change-branches').click();
  await page.locator('#pr-source').selectOption('feature-a');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Draft: 自定义 A 标题');
  assert.equal(await page.locator('#pr-create-delete-source').isChecked(), true);
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /Draft: 自定义 A 标题 !1/);
  await page.getByRole('button', { name: '准备好审核', exact: true }).click();
  assert.match(await page.locator('#pr-request-title').textContent(), /^自定义 A 标题 !1$/);

  // P4 重复分支组合：同源同目标禁用继续并直达 !1；同源不同目标给出非阻塞提醒且允许继续
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-a');
  await page.locator('#pr-target').selectOption('dev');
  assert.equal(await page.locator('#pr-compare-continue').isDisabled(), true);
  assert.equal(await page.locator('#pr-open-duplicate').isVisible(), true);
  await page.locator('#pr-target').selectOption('main');
  assert.equal(await page.locator('#pr-compare-continue').isEnabled(), true);
  assert.match(await page.locator('#pr-create-alert').textContent(), /已有指向其他目标的开放合并请求 !1（→ dev）/);
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-open-duplicate').click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.equal(await page.locator('#pr-request-title').isVisible(), true);
  assert.equal(await page.locator('.pr-create-page').isHidden(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /自定义 A 标题 !1/);
});

test('T1.3 返修回归（A1-02/A1-05）：填单关闭后删目标重入阻断、两步重复与其他目标原 MR 链接直达详情', async t => {
  const page = await open(t, { width: 390, height: 844 });
  await command(page, 'git switch dev');
  await command(page, 'git switch -c aaa');
  await page.locator('#file-editor').fill('排序首位分支 aaa\n');
  for (const text of ['git add hello.txt', 'git commit -m "aaa 提交"', 'git push -u origin aaa']) await command(page, text);
  await feature(page);

  // A1-02（T1.3）：先从终端进入 feature-order -> dev 填单步并填写草稿，再关闭弹窗删除远程 dev，重开弹窗必须退回比较步并阻断
  const oldPushBtn = page.locator('.terminal-mr-shortcut').last().getByRole('button', { name: /为 feature-order 创建合并请求（→ dev）/ });
  await oldPushBtn.click();
  assert.equal(await page.locator('#pr-create-form').isVisible(), true);
  await page.locator('#pr-create-title').fill('保留中的 dev 组合草稿');
  await close(page);
  await command(page, 'git push origin --delete dev');

  const nextIdBefore = (await state(page)).pullRequests.nextId;
  const undoBefore = await page.locator('#pr-undo').getAttribute('title');
  await openPR(page);
  assert.equal(await page.locator('#pr-create-compare').isVisible(), true);
  assert.equal(await page.locator('#pr-create-form').isHidden(), true);
  assert.equal(await page.locator('#pr-target').inputValue(), '');
  assert.match(await page.locator('#pr-create-summary').textContent(), /原目标分支 dev 已在远程删除/);
  assert.equal(await page.locator('#pr-compare-continue').isDisabled(), true);
  assert.equal((await state(page)).pullRequests.nextId, nextIdBefore);
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoBefore);

  // 未恢复 dev 前，手动改选有效目标 main 才允许继续（不串入 dev 组合草稿）；恢复 dev 后选回 dev 仍保留原草稿
  await page.locator('#pr-target').selectOption('main');
  assert.equal(await page.locator('#pr-compare-continue').isEnabled(), true);
  await page.locator('#pr-compare-continue').click();
  assert.notEqual(await page.locator('#pr-create-title').inputValue(), '保留中的 dev 组合草稿');

  // 恢复远程 dev 后选回 feature-order -> dev 仍能恢复原合法草稿并创建 !1
  await close(page);
  await command(page, 'git switch dev');
  await command(page, 'git push -u origin dev');
  await openPR(page);
  await page.locator('#pr-change-branches').click();
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), '保留中的 dev 组合草稿');
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /保留中的 dev 组合草稿 !1/);

  // A1-05（1）Step 1 同源同目标重复链接直达 !1 概览
  const undoAfterCreate = await page.locator('#pr-undo').getAttribute('title');
  const nextIdAfterCreate = (await state(page)).pullRequests.nextId;
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-open-duplicate').click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.equal(await page.locator('#pr-request-title').isVisible(), true);
  assert.equal(await page.locator('#pr-tab-conversation').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.pr-create-page').isHidden(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
  assert.equal((await state(page)).pullRequests.nextId, nextIdAfterCreate);
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoAfterCreate);

  // A1-05（2）Step 1 同源其他目标提醒内的「查看 !1」链接直达 !1 概览
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-create-alert').getByRole('button', { name: '查看 !1' }).click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.equal(await page.locator('#pr-request-title').isVisible(), true);
  assert.equal(await page.locator('#pr-tab-conversation').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.pr-create-page').isHidden(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
  assert.equal((await state(page)).pullRequests.nextId, nextIdAfterCreate);
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoAfterCreate);

  // A1-05（3）从旧终端入口进入 Step 2 填写步后点击 #pr-compose-open-duplicate 直达 !1 概览
  await close(page);
  await oldPushBtn.click();
  assert.equal(await page.locator('#pr-create-form').isVisible(), true);
  assert.equal(await page.locator('#pr-compose-open-duplicate').isVisible(), true);
  await page.locator('#pr-compose-open-duplicate').click();
  assert.equal(await page.locator('#pr-detail').isVisible(), true);
  assert.equal(await page.locator('#pr-request-title').isVisible(), true);
  assert.equal(await page.locator('#pr-tab-conversation').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.pr-create-page').isHidden(), true);
  assert.match(await page.locator('#pr-request-title').textContent(), /!1/);
  assert.equal((await state(page)).pullRequests.nextId, nextIdAfterCreate);
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoAfterCreate);
});

test('T1.3 返修回归（A1-03/A1-06/A1-07）：390px 长输入不溢出、取消自动草稿持久化与 160 字符草稿边界', async t => {
  const page = await open(t, { width: 390, height: 844 });
  // A1-06：单提交为 Draft: Order 时，取消草稿复选框后切换预览与返回分支组合均不回弹，且最终按就绪创建
  await command(page, 'git switch dev');
  await command(page, 'git switch -c feature-draft');
  await page.locator('#file-editor').fill('草稿自动标题测试\n');
  for (const text of ['git add hello.txt', 'git commit -m "Draft: Order"', 'git push -u origin feature-draft']) await command(page, text);
  await page.locator('.terminal-mr-shortcut').last().locator('.terminal-mr-btn').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Draft: Order');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), true);
  await page.locator('#pr-create-draft').uncheck();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Order');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), false);
  await page.locator('#pr-create-preview').getByRole('button', { name: '提交（1）' }).click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Order');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), false);
  await page.locator('#pr-change-branches').click();
  await page.locator('#pr-source').selectOption('dev');
  await page.locator('#pr-source').selectOption('feature-draft');
  await page.locator('#pr-compare-continue').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Order');
  assert.equal(await page.locator('#pr-create-draft').isChecked(), false);
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /^Order !1$/);
  assert.equal((await state(page)).pullRequests.requests[0].draft, false);
  await close(page);

  // A1-06（第 3 轮）：重复前缀 Draft: Draft: Order 取消草稿后，直接创建、切预览再创建、改目标再切回创建三条路径均保持标题与开放状态一致
  const setupRepeatedDraft = async () => {
    const p = await open(t, { width: 390, height: 844 });
    await command(p, 'git switch dev');
    await command(p, 'git switch -c feature-order');
    await p.locator('#file-editor').fill('重复草稿前缀测试\n');
    for (const text of ['git add hello.txt', 'git commit -m "Draft: Draft: Order"', 'git push -u origin feature-order']) await command(p, text);
    await p.locator('.terminal-mr-shortcut').last().locator('.terminal-mr-btn').click();
    assert.equal(await p.locator('#pr-create-title').inputValue(), 'Draft: Draft: Order');
    assert.equal(await p.locator('#pr-create-draft').isChecked(), true);
    await p.locator('#pr-create-draft').uncheck();
    assert.equal(await p.locator('#pr-create-title').inputValue(), 'Order');
    assert.equal(await p.locator('#pr-create-draft').isChecked(), false);
    return p;
  };
  const assertReadyOrderCreated = async p => {
    await p.locator('#pr-create-submit').click();
    assert.equal(await p.locator('#pr-detail').isVisible(), true);
    assert.match(await p.locator('#pr-request-title').textContent(), /^Order !1$/);
    assert.equal(await p.locator('.pr-meta .pr-status.open').textContent(), '开放');
    const created = (await state(p)).pullRequests.requests[0];
    assert.equal(created.title, 'Order');
    assert.equal(created.draft, false);
  };

  // 路径 1：取消草稿后直接创建
  const pDirect = await setupRepeatedDraft();
  await assertReadyOrderCreated(pDirect);

  // 路径 2：取消草稿后切换「提交（1）」预览再创建
  const pPreview = await setupRepeatedDraft();
  await pPreview.locator('#pr-create-preview').getByRole('button', { name: '提交（1）' }).click();
  assert.equal(await pPreview.locator('#pr-create-title').inputValue(), 'Order');
  assert.equal(await pPreview.locator('#pr-create-draft').isChecked(), false);
  await assertReadyOrderCreated(pPreview);

  // 路径 3：取消草稿后「更改分支」将目标从 dev 切至 main 再切回 dev 并继续创建，且验证仅填连续前缀时禁用提交
  const pReturn = await setupRepeatedDraft();
  await pReturn.locator('#pr-change-branches').click();
  await pReturn.locator('#pr-target').selectOption('main');
  await pReturn.locator('#pr-target').selectOption('dev');
  await pReturn.locator('#pr-compare-continue').click();
  assert.equal(await pReturn.locator('#pr-create-title').inputValue(), 'Order');
  assert.equal(await pReturn.locator('#pr-create-draft').isChecked(), false);
  await assertReadyOrderCreated(pReturn);

  // 仅填重复草稿前缀 Draft: [Draft] 时正文为空，禁用提交且不污染撤销
  const pEmpty = await setupRepeatedDraft();
  const undoEmptyBefore = await pEmpty.locator('#pr-undo').getAttribute('title');
  await pEmpty.locator('#pr-create-title').fill('Draft: [Draft] ');
  assert.equal(await pEmpty.locator('#pr-create-draft').isChecked(), true);
  assert.equal(await pEmpty.locator('#pr-create-submit').isDisabled(), true);
  await pEmpty.locator('#pr-create-title').press('Enter');
  assert.equal(await pEmpty.locator('#pr-undo').getAttribute('title'), undoEmptyBefore);
  assert.equal((await state(pEmpty)).pullRequests.requests.length, 0);

  // A1-07 & A1-03：推送 56 字符合法长分支，同时验证 160/153 字符加去草稿前缀及 390px 填写步与比较步零溢出
  const longBranch = 'f' + 'x'.repeat(55);
  await command(page, 'git switch dev');
  await command(page, 'git switch -c ' + longBranch);
  await page.locator('#file-editor').fill('长度与断行回归\n');
  for (const text of ['git add hello.txt', 'git commit -m "长度测试提交"', 'git push -u origin ' + longBranch]) await command(page, text);
  await page.locator('.terminal-mr-shortcut').last().locator('.terminal-mr-btn').click();
  assert.equal(await page.locator('#pr-create-form').isVisible(), true);

  // A1-03（填写步）：56 字符长分支在 390px 下 #pr-panel 宽差 <= 1px
  const composeOverflow = await page.locator('#pr-panel').evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(composeOverflow <= 1, '390px 填写步长分支 #pr-panel 不能横向溢出：' + composeOverflow);

  // A1-07（160 字符 + Draft: = 167）：保留完整标题、提示超限、禁用提交且 Enter/submit 不调用平台不污撤销栈
  const title160 = 'a'.repeat(160);
  const undoBeforeOver = await page.locator('#pr-undo').getAttribute('title');
  const reqCountBeforeOver = (await state(page)).pullRequests.requests.length;
  await page.locator('#pr-create-title').fill(title160);
  await page.locator('#pr-create-draft').check();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Draft: ' + title160);
  assert.equal(await page.locator('#pr-create-title-error').isVisible(), true);
  assert.match(await page.locator('#pr-create-title-error').textContent(), /167.*160/);
  assert.equal(await page.locator('#pr-create-submit').isDisabled(), true);
  await page.locator('#pr-create-title').press('Enter');
  await page.locator('#pr-create-form').evaluate(form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  assert.equal(await page.locator('#pr-undo').getAttribute('title'), undoBeforeOver);
  assert.equal((await state(page)).pullRequests.requests.length, reqCountBeforeOver);

  // 取消草稿后恢复 160 字符，提示消失且可提交
  await page.locator('#pr-create-draft').uncheck();
  assert.equal(await page.locator('#pr-create-title').inputValue(), title160);
  assert.equal(await page.locator('#pr-create-title-error').isHidden(), true);
  assert.equal(await page.locator('#pr-create-submit').isEnabled(), true);

  // 153 字符 + Draft: 恰为 160 字符，可通过按钮正常创建草稿 MR !2
  const title153 = 'a'.repeat(153);
  await page.locator('#pr-create-title').fill(title153);
  await page.locator('#pr-create-draft').check();
  assert.equal(await page.locator('#pr-create-title').inputValue(), 'Draft: ' + title153);
  assert.equal(await page.locator('#pr-create-title-error').isHidden(), true);
  assert.equal(await page.locator('#pr-create-submit').isEnabled(), true);
  await page.locator('#pr-create-submit').click();
  assert.match(await page.locator('#pr-request-title').textContent(), /!2$/);
  assert.equal((await state(page)).pullRequests.requests[1].draft, true);
  assert.equal((await state(page)).pullRequests.requests[1].title.length, 160);

  // 用 125 个 t 作为标题创建指向 main 的 !3（同源多目标 + Enter 创建合法 125 字标题）
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption(longBranch);
  await page.locator('#pr-target').selectOption('main');
  await page.locator('#pr-compare-continue').click();
  const title125 = 't'.repeat(125);
  await page.locator('#pr-create-title').fill(title125);
  await page.locator('#pr-create-title').press('Enter');
  assert.match(await page.locator('#pr-request-title').textContent(), /!3$/);

  // A1-03（比较步）：再次新建 longBranch -> main 触发 125 字重复 MR 提示，#pr-panel 宽差 <= 1px
  await page.locator('#pr-new-detail').click();
  await page.locator('#pr-source').selectOption(longBranch);
  await page.locator('#pr-target').selectOption('main');
  assert.equal(await page.locator('#pr-open-duplicate').isVisible(), true);
  const compareOverflow = await page.locator('#pr-panel').evaluate(el => el.scrollWidth - el.clientWidth);
  assert.ok(compareOverflow <= 1, '390px 比较步 125 字重复标题提示 #pr-panel 不能横向溢出：' + compareOverflow);
});

test('T1.4：S1 旧稿不批新版、S2 删源禁批、P1 回退不误合并、活动流去重、经办人调整与提交倒序', async t => {
  const page = await open(t);
  await feature(page);
  await page.locator('#file-editor').fill('订单第二版\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版提交"', 'git push']) await command(page, text);

  // 发起页预览与详情提交页均按新到旧倒序展示（C4 在 C3 前）
  await openPR(page);
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-order');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-preview').getByRole('button', { name: '提交（2）' }).click();
  const previewCommitIds = await page.locator('#pr-create-preview .pr-commit-row .pr-ref').allTextContents();
  assert.deepEqual(previewCommitIds, ['C4', 'C3']);
  await page.locator('#pr-create-title').fill('订单审核闭环测试');
  await page.locator('#pr-create-submit').click();

  // 详情「提交」页按新到旧倒序展示，且侧边栏展示并可调整经办人
  await page.locator('#pr-tab-commits').click();
  const detailCommitIds = await page.locator('.pr-commit .pr-ref').allTextContents();
  assert.deepEqual(detailCommitIds, ['C4', 'C3']);
  assert.match(await page.locator('.pr-side-assignee').textContent(), /我的本地/);
  await page.locator('.pr-side-edit-assignee summary').click();
  await page.locator('#pr-side-assignee-select').selectOption('remote');
  await page.locator('.pr-side-edit-assignee').getByRole('button', { name: '保存经办人' }).click();
  assert.match(await page.locator('.pr-side-assignee').textContent(), /模拟协作者/);

  // 活动流去重：发表评论、行内讨论与回复后，活动记录不重复出现全文
  await conversation(page);
  await page.locator('#pr-comment-body').fill('唯一普通评论正文XYZ');
  await page.getByRole('button', { name: '发表评论' }).click();
  await role(page, 'remote');
  await files(page);
  await page.getByRole('button', { name: '评论 hello.txt · 新行 1' }).click();
  await page.locator('#pr-inline-comment').fill('唯一行内讨论正文ABC');
  await page.getByRole('button', { name: '提交讨论' }).click();
  await conversation(page);
  await page.locator('#pr-reply-2').fill('唯一讨论回复正文DEF');
  await page.getByRole('button', { name: '回复 #2', exact: true }).click();
  const timelineText = await page.locator('.pr-timeline').textContent();
  assert.doesNotMatch(timelineText, /唯一普通评论正文XYZ|唯一行内讨论正文ABC|唯一讨论回复正文DEF/);

  // S1：审核人在 C4 填写审核意见并勾选批准但不提交；作者推送 C5 后，审核人旧稿不能直接批准 C5
  await review(page);
  await page.locator('#pr-review-body').fill('已经看过 C4，准备批准');
  await page.locator('#pr-review-approve').check();
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单第三版 C5\n');
  for (const text of ['git add hello.txt', 'git commit -m "第三版 C5"', 'git push']) await command(page, text);
  await openPR(page);
  await role(page, 'remote');
  assert.equal(await page.locator('#pr-review-stale').isVisible(), true);
  assert.match(await page.locator('#pr-review-stale').textContent(), /C4.*C5/);
  assert.equal(await page.locator('#pr-review-body').inputValue(), '已经看过 C4，准备批准');
  assert.equal(await page.locator('#pr-review-approve').isChecked(), false);
  assert.equal(await page.locator('#pr-review-comment').isChecked(), true);
  // 未重新确认直接点提交，被平台版本校验拒绝，不会写入批准
  await page.getByRole('button', { name: '提交审核' }).click();
  assert.match(await page.locator('#pr-feedback').textContent(), /版本已变化/);
  assert.equal((await state(page)).pullRequests.requests[0].reviews.length, 0);
  // 查看新改动后主动重新勾选批准并提交，成功批准 C5 且活动记录不重复审核正文
  await page.locator('#pr-review-approve').check();
  await page.getByRole('button', { name: '提交审核' }).click();
  assert.match(await page.locator('.pr-meta-sidebar').textContent(), /模拟协作者.*已批准/);
  assert.doesNotMatch(await page.locator('.pr-timeline').textContent(), /已经看过 C4，准备批准/);

  // S2：删除远程来源分支后，概览隐藏快捷批准且批准归零，文件变化页给出恢复指引
  await close(page);
  await page.locator('#terminal-local').click();
  await command(page, 'git push origin --delete feature-order');
  await openPR(page);
  await role(page, 'remote');
  assert.equal(await page.locator('#pr-quick-approve').count(), 0);
  assert.match(await page.locator('.pr-merge-widget').textContent(), /有效批准 0 \/ 1/);
  await files(page);
  assert.equal(await page.locator('#pr-missing-branch-notice').isVisible(), true);
  assert.match(await page.locator('#pr-missing-branch-notice').textContent(), /feature-order/);

  // 恢复分支后，再执行 P1 来源回退：MR 仍保持开放不标已合并，执行 git status 二次同步仍开放，隐藏快捷批准
  await close(page);
  await page.locator('#terminal-local').click();
  await command(page, 'git push -u origin feature-order');
  await command(page, 'git reset --hard dev');
  await command(page, 'git push --force-with-lease');
  await command(page, 'git status');
  await openPR(page);
  assert.equal((await state(page)).pullRequests.requests[0].status, 'open');
  assert.equal(await page.locator('.pr-meta .pr-status.open').count(), 1);
  await role(page, 'remote');
  await conversation(page);
  assert.equal(await page.locator('#pr-quick-approve').count(), 0);
  assert.match(await page.locator('.pr-merge-widget').textContent(), /没有尚未合入目标的提交/);
  await files(page);
  assert.equal(await page.locator('#pr-empty-diff-notice').isVisible(), true);
  assert.equal(await page.locator('#pr-review-approve').count(), 0);
});

test('T1.4 返修回归（A1-08/A1-09）：同审核人多轮审核正文恰见一次、目标或共同祖先推进精准提示', async t => {
  // A1-08：同一审核人先对 C3 要求修改并写正文，补推 C4 后再批准，早期与新轮次正文均在可见概览恰出现 1 次
  const page = await open(t);
  await feature(page);
  await create(page, false, '多轮审核历史验证');
  await role(page, 'remote');

  // 发表普通评论、行内讨论与回复，确保去重仍保持恰出现 1 次
  await page.locator('#pr-comment-body').fill('普通评论唯一正文U1');
  await page.getByRole('button', { name: '发表评论' }).click();
  await files(page);
  await page.getByRole('button', { name: '评论 hello.txt · 新行 1' }).click();
  await page.locator('#pr-inline-comment').fill('行内讨论唯一正文U2');
  await page.getByRole('button', { name: '提交讨论' }).click();
  await conversation(page);
  await page.locator('#pr-reply-2').fill('讨论回复唯一正文U3');
  await page.getByRole('button', { name: '回复 #2', exact: true }).click();

  await review(page);
  await page.locator('#pr-review-body').fill('FirstReviewR1');
  await submitReview(page, 'changes');
  const countOccurrences = (text, needle) => text.split(needle).length - 1;
  const overviewRound1 = await page.locator('#pr-detail').textContent();
  assert.equal(countOccurrences(overviewRound1, 'FirstReviewR1'), 1);

  // 作者补推 C4，同一审核人快捷批准，随后确认 FirstReviewR1 仍在历史审核记录中恰见 1 次且最新批准生效
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('修订后 C4\n');
  for (const text of ['git add hello.txt', 'git commit -m "修订 C4"', 'git push']) await command(page, text);
  await openPR(page);
  await role(page, 'remote');
  await page.locator('#pr-quick-approve').click();
  const overviewRound2 = await page.locator('#pr-detail').textContent();
  assert.equal(countOccurrences(overviewRound2, 'FirstReviewR1'), 1);
  assert.equal(countOccurrences(overviewRound2, '普通评论唯一正文U1'), 1);
  assert.equal(countOccurrences(overviewRound2, '行内讨论唯一正文U2'), 1);
  assert.equal(countOccurrences(overviewRound2, '讨论回复唯一正文U3'), 1);
  assert.match(await page.locator('.pr-review-history').textContent(), /历史审核（要求修改）.*C3.*FirstReviewR1/);
  assert.match(await page.locator('.pr-merge-widget').textContent(), /有效批准 1 \/ 1/);
  assert.match(await page.locator('.pr-meta-sidebar').textContent(), /模拟协作者.*已批准/);
  assert.doesNotMatch(await page.locator('.pr-timeline').textContent(), /FirstReviewR1|普通评论唯一正文U1|行内讨论唯一正文U2|讨论回复唯一正文U3/);

  // A1-09（1）：来源 C4 不变，目标分支 dev 独立推进至 C5（仅 base 变化），提示明确指明目标分支 C2 -> C5
  const pageBase = await open(t);
  await feature(pageBase);
  await pageBase.locator('#file-editor').fill('订单第二版 C4\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版 C4"', 'git push']) await command(pageBase, text);
  await create(pageBase, false, '目标独立推进提示测试');
  await role(pageBase, 'remote');
  await review(pageBase);
  await pageBase.locator('#pr-review-body').fill('基于 C2 审过 C4');
  await pageBase.locator('#pr-review-approve').check();
  await close(pageBase);

  await pageBase.locator('#terminal-local').click();
  await command(pageBase, 'git switch dev');
  await pageBase.locator('#file-select').selectOption('README.md');
  await pageBase.locator('#file-editor').fill('目标分支独立更新 C5\n');
  for (const text of ['git add README.md', 'git commit -m "目标独立推进 C5"', 'git push']) await command(pageBase, text);

  await openPR(pageBase);
  await role(pageBase, 'remote');
  assert.equal(await pageBase.locator('#pr-review-stale').isVisible(), true);
  const baseStaleText = await pageBase.locator('#pr-review-stale').textContent();
  assert.match(baseStaleText, /目标分支由 C2 更新至 C5/);
  assert.doesNotMatch(baseStaleText, /C4.*C4/);
  assert.equal(await pageBase.locator('#pr-review-body').inputValue(), '基于 C2 审过 C4');
  assert.equal(await pageBase.locator('#pr-review-approve').isChecked(), false);
  assert.equal(await pageBase.locator('#pr-review-comment').isChecked(), true);
  await pageBase.getByRole('button', { name: '提交审核' }).click();
  assert.match(await pageBase.locator('#pr-feedback').textContent(), /版本已变化/);
  assert.equal((await state(pageBase)).pullRequests.requests[0].reviews.length, 0);

  // A1-09（2）：来源 C4 不变，目标分支 dev 快进至 C3（base 与 mergeBase 同时由 C2 推进至 C3），提示明确指明目标与共同祖先变化
  const pageMergeBase = await open(t);
  await feature(pageMergeBase);
  await pageMergeBase.locator('#file-editor').fill('订单第二版 C4\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版 C4"', 'git push']) await command(pageMergeBase, text);
  await create(pageMergeBase, false, '共同祖先前进提示测试');
  await role(pageMergeBase, 'remote');
  await review(pageMergeBase);
  await pageMergeBase.locator('#pr-review-body').fill('基于共同祖先 C2 审过 C4');
  await pageMergeBase.locator('#pr-review-approve').check();
  await close(pageMergeBase);

  await pageMergeBase.locator('#terminal-local').click();
  await command(pageMergeBase, 'git switch dev');
  await command(pageMergeBase, 'git merge C3');
  await command(pageMergeBase, 'git push');

  await openPR(pageMergeBase);
  await role(pageMergeBase, 'remote');
  assert.equal(await pageMergeBase.locator('#pr-review-stale').isVisible(), true);
  const mbStaleText = await pageMergeBase.locator('#pr-review-stale').textContent();
  assert.match(mbStaleText, /目标分支由 C2 更新至 C3/);
  assert.match(mbStaleText, /比较基线（共同祖先）由 C2 变为 C3/);
  assert.doesNotMatch(mbStaleText, /C4.*C4/);
  assert.equal(await pageMergeBase.locator('#pr-review-body').inputValue(), '基于共同祖先 C2 审过 C4');
  assert.equal(await pageMergeBase.locator('#pr-review-approve').isChecked(), false);
  assert.equal(await pageMergeBase.locator('#pr-review-comment').isChecked(), true);
  await pageMergeBase.getByRole('button', { name: '提交审核' }).click();
  assert.match(await pageMergeBase.locator('#pr-feedback').textContent(), /版本已变化/);
  assert.equal((await state(pageMergeBase)).pullRequests.requests[0].reviews.length, 0);
});
