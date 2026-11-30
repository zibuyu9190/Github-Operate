const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { _electron: electron } = require('playwright');
const { version, repository } = require('../package.json');

// 仅操作 verify-windows.ps1 建立的临时安装或解压目录。生产代码没有更新源覆盖入口。
test('桌面更新经过确认并区分安装版和便携版', { timeout: 120000 }, async t => {
  const scratch = fs.realpathSync(path.join(__dirname, '../target/webui-validation'));
  const executable = fs.realpathSync(process.env.GIT_PLAYGROUND_EXE);
  const batch = fs.realpathSync(process.env.TEMP);
  assert.equal(path.dirname(batch), scratch);
  assert.match(path.basename(batch), /^windows-[0-9a-f]{32}$/);
  const which = path.relative(batch, executable);
  assert.ok([path.join('安装版', 'GitPlayground.exe'), path.join('安装版', 'GitPlaygroundUpgradeTest.exe'),
    path.join('便携版 中文路径', 'GitPlayground.exe')].includes(which));
  const installed = which.startsWith('安装版' + path.sep);
  const packages = installed ? process.env.GIT_PLAYGROUND_UPDATE_PACKAGES : path.resolve(__dirname, '../target/windows');
  const installerName = `GitPlayground-${version}-win-x64-setup.exe`;
  const next = installed ? version : `${Number(version.split('.')[0]) + 1}.0.0`;
  const latest = fs.readFileSync(path.join(packages, 'latest.yml'), 'utf8');
  assert.ok(latest.startsWith(`version: ${version}\n`) || latest.startsWith(`version: ${version}\r\n`));
  let advertised = next;
  let corrupt = true;
  let downloads = 0;
  let startFeed;
  const configured = new Promise(resolve => { startFeed = resolve; });
  const server = http.createServer(async (req, res) => {
    await configured;
    const resource = new URL(req.url, 'http://localhost').pathname;
    if (resource === '/latest.yml') {
      if (advertised === null) res.writeHead(404).end();
      else res.end(latest.replace(/^version: [^\r\n]+/, `version: ${advertised}`));
    } else if (resource === '/' + installerName) {
      downloads++;
      if (corrupt) res.end('损坏的安装包');
      else fs.createReadStream(path.join(packages, installerName)).pipe(res);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { startFeed(); server.closeAllConnections(); server.close(); });
  const config = path.join(path.dirname(executable), 'resources', 'app-update.yml');
  const original = fs.readFileSync(config, 'utf8');
  assert.match(original, /^provider: github$/m);
  const localConfig = `provider: generic\nurl: http://127.0.0.1:${server.address().port}/\nupdaterCacheDirName: upgrade-test\n`;
  fs.writeFileSync(config, localConfig);
  t.after(() => {
    // 升级可能已换成正式版配置，此时无需恢复旧文件。
    if (fs.existsSync(config) && fs.readFileSync(config, 'utf8') === localConfig) fs.writeFileSync(config, original);
  });
  const profile = fs.mkdtempSync(path.join(batch, 'update-profile-'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const application = await electron.launch({ executablePath: executable, args: ['--user-data-dir=' + profile], env });
  const child = application.process();
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) await application.close(); });
  const page = await application.firstWindow();
  await page.locator('#command-form').waitFor();
  const client = await application.evaluateHandle(({ dialog, Menu, shell }) => {
    const prompts = [], opened = [], answers = [];
    dialog.showMessageBox = async (_win, options) => {
      prompts.push(options.message);
      return { response: answers.shift() ?? 0 };
    };
    shell.openExternal = async url => { opened.push(url); };
    return { prompts, answers, opened, nativeMenu: Menu.getApplicationMenu() !== null };
  });
  const current = installed ? '0.0.1' : version;
  assert.equal(await client.evaluate(c => c.nativeMenu), false);
  const trigger = page.getByRole('button', { name: 'Git命令实验室', exact: true });
  const menu = page.getByRole('menu', { name: 'Git命令实验室' });
  assert.equal(await page.getByRole('link', { name: 'Git命令实验室首页' }).locator('.brand-text').evaluate(
    brand => brand.firstChild.textContent), 'Git命令实验室');
  const button = menu.getByRole('menuitem');
  assert.equal(await menu.isVisible(), false);
  assert.equal(await page.locator('.header-actions #desktop-check-update').count(), 0);
  await trigger.click();
  await menu.getByText(`版本 ${current}`, { exact: true }).waitFor();
  await menu.getByText(installed ? '安装版' : '便携版', { exact: true }).waitFor();
  await menu.getByRole('menuitem', { name: '正在检查更新…' }).waitFor();
  assert.equal(await button.isDisabled(), true);
  startFeed();

  async function waitLabel(expected, minimumPrompts = 0) {
    // 更新操作会收起菜单，读取挂载在页面上的实际状态也覆盖下次打开时的文案。
    await page.waitForFunction(text => {
      const item = document.getElementById('desktop-check-update');
      return item?.getAttribute('aria-disabled') === 'false' && item.title.includes(text);
    }, expected);
    assert.ok(await client.evaluate(c => c.prompts.length) >= minimumPrompts);
  }
  async function click(...answers) {
    await client.evaluate((c, values) => { c.answers.push(...values); }, answers);
    if (!await menu.isVisible()) await trigger.click();
    await button.click();
  }
  await waitLabel(`发现 ${next}`);
  await menu.getByRole('menuitem', { name: '检查更新', exact: true }).waitFor();
  assert.equal(downloads, 0);
  assert.equal(await client.evaluate(c => c.prompts.length), 1);
  if (!installed) {
    // 宽屏和窄屏都应贴着左上角展开，避开原生窗口按钮，并悬浮在练习内容上方。
    for (const width of [800, 1024, 1440]) {
      await application.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 820), width);
      await page.waitForFunction(w => window.innerWidth === w, width);
      const triggerRect = await trigger.boundingBox();
      const menuRect = await menu.boundingBox();
      const controlsArea = await page.evaluate(() => navigator.windowControlsOverlay.getTitlebarAreaRect().toJSON());
      assert.ok(triggerRect.y >= 0 && triggerRect.y + triggerRect.height <= controlsArea.height);
      assert.ok(triggerRect.x + triggerRect.width < controlsArea.x + controlsArea.width);
      assert.ok(Math.abs(menuRect.x - triggerRect.x) <= 1 && menuRect.y >= triggerRect.y + triggerRect.height);
      await button.click({ trial: true });
    }
    await page.mouse.move(350, 200);
    await page.screenshot({ path: path.join(batch, '应用菜单.png'), clip: { x: 0, y: 0, width: 460, height: 160 } });
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true);
    await trigger.press('ArrowDown');
    assert.equal(await button.evaluate(el => el === document.activeElement), true);
    await page.locator('#command').click();
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#command').evaluate(el => el === document.activeElement), true);
    await page.reload();
    await waitLabel(`发现 ${next}`, 1);
    await click(1);
    await waitLabel(`发现 ${next}`, 2);
    assert.equal(await menu.isVisible(), false);
    assert.deepEqual(await client.evaluate(c => c.opened), [
      `${repository}/releases/download/v${next}/GitPlayground-${next}-win-x64-portable.zip`
    ]);
    assert.equal(downloads, 0);
    advertised = null;
    await click();
    await waitLabel('重试');
    assert.equal(await client.evaluate(c => c.prompts.at(-1)), '更新未完成');
    advertised = version;
    await click();
    await waitLabel('已是最新版本', 4);
    advertised = '0.0.1';
    await trigger.press('Enter');
    await button.press('Enter');
    await waitLabel('已是最新版本', 5);
    assert.deepEqual(await client.evaluate(c => c.prompts.slice(-2)), ['当前已是最新版本', '当前已是最新版本']);
    return;
  }

  await click(1, 0);
  await waitLabel('重试');
  assert.ok(downloads > 0);
  assert.equal(await client.evaluate(c => c.prompts.at(-1)), '更新未完成');
  corrupt = false;
  await click(1, 0);
  await waitLabel(`重启并更新到 ${next}`);
  assert.equal(await menu.isVisible(), false);
  await trigger.click();
  await menu.getByRole('menuitem', { name: '重启并更新', exact: true }).waitFor();
  await page.keyboard.press('Escape');
  // 用户推迟重启时可以继续完成并记录本轮命令。
  await page.locator('#command').fill('git status');
  await page.locator('#command-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('.terminal-command-status').last().innerText(), /成功/);
  const exit = once(child, 'exit', { signal: AbortSignal.timeout(20000) });
  await click(1);
  assert.equal((await exit)[0], 0);
  // 外层 Windows 脚本确认新进程、实际版本、安装位置与卸载。
});
