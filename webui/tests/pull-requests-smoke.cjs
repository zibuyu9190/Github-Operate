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
async function checks(page) {
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('模拟检查订单新增、购物车提交订单和失败边界，结果符合预期');
  await page.locator('#pr-check-success').click();
}

test('完整 PR 流程：草稿、文件差异、行讨论、修改要求、推送重审、检查、保护和平台合并撤销', async t => {
  const page = await open(t);
  await feature(page); await create(page, true);
  assert.equal(await page.locator('#pr-review-approve').isDisabled(), true);
  await role(page, 'remote');
  assert.equal(await page.locator('#pr-review-approve').isDisabled(), true);
  await role(page, 'local');
  await page.getByRole('button', { name: '准备好审核', exact: true }).click();
  await page.getByRole('button', { name: '文件变化（1）', exact: true }).click();
  assert.match(await page.locator('#pr-diff').textContent(), /订单功能/);
  assert.match(await page.locator('#pr-diff').textContent(), /你好，Git/);
  await page.getByRole('button', { name: '提交（1）', exact: true }).click();
  assert.match(await page.locator('.pr-commit').textContent(), /C3.*订单功能/);
  await page.getByRole('button', { name: '讨论与审核', exact: true }).click();
  await role(page, 'remote');
  await page.locator('#pr-comment-body').fill('请补订单失败时的处理');
  await page.locator('#pr-comment-path').selectOption('hello.txt');
  await page.locator('#pr-comment-line').fill('1');
  await page.getByRole('button', { name: '发起需解决的讨论' }).click();
  await page.locator('#pr-review-body').fill('补充边界后再合入');
  await page.locator('#pr-review-changes').click();
  await close(page);
  await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单功能与失败处理\n');
  for (const text of ['git add hello.txt', 'git commit -m "补充失败处理"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-gates').textContent(), /要求修改/);
  await page.locator('#pr-reply-1').fill('已补充并自测');
  await page.getByRole('button', { name: '回复 #1', exact: true }).click();
  await page.getByRole('button', { name: '解决讨论', exact: true }).click();
  await role(page, 'remote'); await page.locator('#pr-review-approve').click();
  await role(page, 'integrator'); await page.locator('#pr-protection').check();
  await page.locator('#pr-run-checks').click();
  assert.equal(await page.locator('#pr-merge').isDisabled(), true);
  await page.locator('#pr-check-report').fill('模拟订单边界测试失败');
  await page.locator('#pr-check-failure').click();
  assert.equal(await page.locator('#pr-merge').isDisabled(), true);
  assert.equal(await page.locator('#pr-check-success').count(), 0);
  await page.locator('#pr-run-checks').click();
  await page.locator('#pr-check-report').fill('修正后重新模拟，订单及关联购物车场景通过');
  await page.locator('#pr-check-success').click();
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
  await role(page, 'remote'); await page.locator('#pr-review-approve').click();
  await role(page, 'integrator'); await checks(page);
  assert.equal(await page.locator('#pr-merge').isEnabled(), true);
  await close(page); await page.locator('#terminal-local').click();
  await page.locator('#file-editor').fill('订单功能第二版\n');
  for (const text of ['git add hello.txt', 'git commit -m "第二版"', 'git push']) await command(page, text);
  await page.locator('#pr-open').click();
  assert.match(await page.locator('#pr-gates').textContent(), /需要至少一位.*尚未完成/);
  await role(page, 'remote'); await page.locator('#pr-review-approve').click();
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
  await role(page, 'remote'); await page.locator('#pr-review-approve').click();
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
  await page.locator('#pr-review-body').fill('作者自己的未发送评论');
  await role(page, 'remote');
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
  assert.equal(await page.locator('#pr-review-body').inputValue(), '');
  await page.locator('#pr-review-body').fill('第二个 PR 的意见');
  await page.locator('#pr-list button').filter({ hasText: '#1 ' }).click();
  assert.equal(await page.locator('#pr-review-body').inputValue(), '作者自己的未发送评论');
  await role(page, 'remote');
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  await page.locator('#pr-review-approve').click();
  await page.locator('#pr-review-body').fill('审批后才写的内容');
  await page.locator('#pr-undo').click();
  assert.equal(await page.locator('#pr-review-body').inputValue(), '审核人的未发送意见');
  assert.equal((await state(page)).pullRequests.requests[0].reviews.length, 0);
  await page.locator('#pr-new').click();
  assert.equal(await page.locator('#pr-create-title').inputValue(), '审核人创建草稿');
});
