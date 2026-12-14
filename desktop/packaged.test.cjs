const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');
const { _electron: electron } = require('playwright');

const project = fs.realpathSync(path.resolve(__dirname, '..'));
const executable = process.env.GIT_PLAYGROUND_EXE || path.join(project, 'target/windows/win-unpacked/GitPlayground.exe');
const scratch = path.join(project, 'target', 'webui-validation');

/** 以同一独立用户目录连续启动两次，验证关闭窗口确实结束进程，并且练习不会跨会话恢复。 */
test('桌面成品可离线提交、撤销、复制及审核，重新打开回到初始练习', { timeout: 120000 }, async t => {
  fs.mkdirSync(scratch, { recursive: true });
  assert.equal(fs.realpathSync(scratch), scratch);
  const profile = fs.mkdtempSync(path.join(scratch, 'desktop-profile-'));
  const env = { ...process.env, TEMP: profile, TMP: profile, TMPDIR: profile, APPDATA: profile, LOCALAPPDATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  async function launch() {
    const application = await electron.launch({ executablePath: executable,
      args: ['--user-data-dir=' + profile, '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'], env });
    const child = application.process();
    t.after(async () => { if (child.exitCode === null && child.signalCode === null) await application.close(); });
    const page = await application.firstWindow();
    await page.locator('#scenes [data-scene]').first().waitFor();
    await page.context().setOffline(true);
    await page.reload();
    await page.locator('#scenes [data-scene]').first().waitFor();
    assert.equal(await page.locator('#scenes [data-scene]').count(), 9);
    assert.equal(await page.locator('#scene-title').textContent(), '基础提交');
    assert.equal(await page.locator('#head-label').textContent(), 'main');
    assert.equal(await page.locator('.terminal-entry').count(), 0);
    assert.equal(await application.evaluate(({ app }) => app.isPackaged), true);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    return { application, page };
  }
  async function closeWindow(application) {
    const closed = once(application.process(), 'exit', { signal: AbortSignal.timeout(15000) });
    await application.evaluate(({ BrowserWindow }) => { setImmediate(() => BrowserWindow.getAllWindows()[0].close()); });
    assert.equal((await closed)[0], 0);
  }

  const { application, page } = await launch();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // 截获系统浏览器调用，既验证手册的真实点击路径，也避免在测试机打开网页。
  const external = await application.evaluateHandle(({ shell }) => {
    const opened = [];
    shell.openExternal = async url => { opened.push(url); };
    return opened;
  });
  await page.locator('#help-button').click();
  const manual = page.locator('#help-dialog a[href^="https://git-scm.com/"]:visible').first();
  const address = await manual.getAttribute('href');
  await manual.click();
  await page.evaluate(() => { window.open('https://example.invalid/', '_blank'); });
  await page.keyboard.press('Escape');
  assert.deepEqual(await external.jsonValue(), [address]);
  assert.equal(application.windows().length, 1);
  await external.dispose();
  async function command(text) {
    await page.locator('#command').fill(text);
    await page.locator('#command-form').evaluate(form => form.requestSubmit());
    assert.match(await page.locator('.terminal-command-status').last().textContent(), /成功/);
  }
  await command('git switch -c desktop-pr');
  await page.locator('#file-editor').fill('桌面版离线练习\n');
  await command('git add hello.txt');
  await command('git commit -m "桌面离线提交"');
  assert.equal(await page.locator('#graph .commit-node').count(), 4);
  await page.locator('#undo-command').click();
  assert.equal(await page.locator('#graph .commit-node').count(), 3);
  await command('git commit -m "桌面离线提交"');
  await command('git push -u origin desktop-pr');

  // 写入前在主进程内读取原有格式，测试完成后原样恢复，内容不进入测试日志。
  const restore = await application.evaluateHandle(async ({ clipboard, ClipboardItem }) => {
    const saved = [];
    for (const item of await clipboard.read()) {
      // Windows 的空剪贴板可能返回一个没有 MIME 类型的占位项。
      if (!item.types.length) continue;
      const values = {};
      for (const type of item.types) values[type] = await item.getType(type);
      saved.push(new ClipboardItem(values));
    }
    return () => saved.length ? clipboard.write(saved) : clipboard.clear();
  });
  try {
    await page.locator('#terminal-history-copy').click();
    await page.waitForFunction(() => document.querySelector('.terminal-history-feedback').textContent.includes('已复制'));
    assert.match(await application.evaluate(({ clipboard }) => clipboard.readText()), /git push -u origin desktop-pr/);
  } finally {
    await restore.evaluate(restoreClipboard => restoreClipboard());
    await restore.dispose();
  }
  await page.locator('#repository-open').click();
  await page.locator('#repo-tab-pr').click();
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('desktop-pr');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('桌面验收');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.equal(await page.locator('#pr-request-title').textContent(), '桌面验收 !1');
  await page.locator('#pr-actor').selectOption('remote');
  await page.locator('#pr-quick-approve').click();
  assert.equal(await page.locator('#pr-quick-approve').textContent(), '已批准');
  await page.locator('#pr-actor').selectOption('integrator');
  await page.locator('#pr-tab-checks').click();
  assert.equal(await page.locator('#pr-run-checks').isEnabled(), true);
  assert.deepEqual(errors, []);
  await closeWindow(application);
  const reopened = await launch();
  await closeWindow(reopened.application);
});
