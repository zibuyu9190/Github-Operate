const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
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
    const menu = Menu.getApplicationMenu();
    const action = menu.getMenuItemById('check-update');
    return { prompts, answers, opened, action, edition: menu.items[0].submenu.items[0].label };
  });
  const current = installed ? '0.0.1' : version;
  assert.equal(await client.evaluate(c => c.edition), `${installed ? '安装版' : '便携版'} ${current}`);
  const button = page.locator('.header-actions #desktop-check-update');
  await button.waitFor();
  await page.getByRole('button', { name: '正在检查更新…', exact: true }).waitFor();
  assert.equal(await button.isDisabled(), true);
  startFeed();

  async function waitLabel(expected, minimumPrompts = 0) {
    const until = Date.now() + 30000;
    let state;
    do {
      state = await client.evaluate(c => [c.action.enabled, c.action.label, c.prompts]);
      if (state[0] && state[1].includes(expected) && state[2].length >= minimumPrompts) return;
      await delay(100);
    } while (Date.now() < until);
    assert.fail(`等待菜单「${expected}」超时，当前 ${JSON.stringify(state)}`);
  }
  async function click(...answers) {
    await client.evaluate((c, values) => { c.answers.push(...values); }, answers);
    await button.click();
  }
  await waitLabel(`发现 ${next}`);
  await page.getByRole('button', { name: '检查更新', exact: true }).waitFor();
  assert.equal(downloads, 0);
  assert.equal(await client.evaluate(c => c.prompts.length), 1);
  if (!installed) {
    await page.reload();
    await page.getByRole('button', { name: '检查更新', exact: true }).waitFor();
    await click(1);
    await waitLabel(`发现 ${next}`, 2);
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
    await client.evaluate(c => { c.action.click(); });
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
  await page.getByRole('button', { name: '重启并更新', exact: true }).waitFor();
  // 用户推迟重启时可以继续完成并记录本轮命令。
  await page.locator('#command').fill('git status');
  await page.locator('#command-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('.terminal-command-status').last().innerText(), /成功/);
  const exit = once(child, 'exit', { signal: AbortSignal.timeout(20000) });
  await click(1);
  assert.equal((await exit)[0], 0);
  // 外层 Windows 脚本确认新进程、实际版本、安装位置与卸载。
});
