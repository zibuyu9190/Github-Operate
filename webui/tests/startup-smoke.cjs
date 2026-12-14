const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { before, after, test } = require('node:test');

const project = fs.realpathSync(path.resolve(__dirname, '../..'));
const scratch = path.join(project, 'target', 'webui-validation');
const webRoot = path.join(project, 'webui');
const html = fs.readFileSync(path.join(webRoot, 'index.html'), 'utf8');
const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(match => match[1]);
let browser;

before(async () => {
  fs.mkdirSync(scratch, { recursive: true });
  assert.equal(fs.realpathSync(scratch), scratch, '浏览器数据必须保留在项目验证目录');
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = scratch;
  assert.ok(process.env.GIT_PLAYGROUND_CHROMIUM);
  browser = await require('playwright').chromium.launch({ executablePath: process.env.GIT_PLAYGROUND_CHROMIUM });
});
after(async () => browser?.close());

/** 使用真正的 HTTP 404 复现旧路由，而不是只通过 file:// 检查磁盘资源齐全。 */
async function open(t, missing = []) {
  const routes = new Map([['/', 'index.html'], ...assets.map(asset => ['/' + asset, asset])]);
  const server = http.createServer((request, response) => {
    const file = routes.get(request.url.split('?')[0]);
    if (!file || missing.includes(file)) {
      response.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      response.end('Not found.'); return;
    }
    const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(fs.readFileSync(path.join(webRoot, file)));
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [], failures = new Set();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) failures.add(new URL(response.url()).pathname.slice(1));
  });
  page.on('requestfailed', request => failures.add(new URL(request.url()).pathname.slice(1)));
  t.after(async () => {
    await page.close();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(errors, []);
    assert.deepEqual([...failures].sort(), [...missing].sort(), '只能出现本场景明确模拟的资源错误');
  });
  await page.goto('http://127.0.0.1:' + server.address().port);
  assert.equal(await page.locator('#graph .commit-node').count(), 3, '页面必须完成提交图初始化');
  assert.equal(await page.locator('#scenes button').count(), 9);
  return page;
}

async function command(page, text) {
  await page.locator('#command').fill(text); await page.locator('#command').press('Enter');
  assert.match(await page.locator('.terminal-command-status').last().textContent(), /成功/);
}

test('完整 HTTP 服务启动后可执行命令并创建 PR，没有资源错误或降级提示', async t => {
  const page = await open(t);
  assert.equal(await page.locator('#startup-notice').count(), 0);
  await command(page, 'git switch dev'); await command(page, 'git switch -c feature-http');
  await page.locator('#file-editor').fill('HTTP 发布验收\n');
  for (const text of ['git add hello.txt', 'git commit -m "HTTP 启动验证"', 'git push -u origin feature-http']) await command(page, text);
  await page.locator('#repository-open').click();
  await page.locator('#repo-tab-pr').click();
  await page.locator('#pr-new').click();
  await page.locator('#pr-source').selectOption('feature-http');
  await page.locator('#pr-target').selectOption('dev');
  await page.locator('#pr-compare-continue').click();
  await page.locator('#pr-create-title').fill('HTTP 服务上的 PR');
  await page.locator('#pr-create-form').evaluate(form => form.requestSubmit());
  assert.match(await page.locator('#pr-request-title').textContent(), /HTTP 服务上的 PR !1/);
});

for (const missing of [
  ['pull-requests.js', 'pull-request-view.js', 'pull-requests.css'],
  ['pull-requests.js'], ['pull-request-view.js'], ['pull-requests.css']
]) test('PR 资源 404 时仍能练习、撤销和重置，并提示更新服务：' + missing.join(', '), async t => {
  const page = await open(t, missing);
  assert.match(await page.locator('#startup-notice').textContent(), /普通 Git 练习仍可使用.*重新双击桌面快捷方式/);
  assert.equal(await page.locator('#pr-open').count(), 0);
  assert.equal(await page.locator('#repo-tab-pr').count(), 0);
  assert.equal(await page.locator('#repository-open').textContent(), '仓库浏览');
  await command(page, 'git switch dev');
  await page.locator('#file-editor').fill('缺少 PR 扩展时仍可提交\n');
  await command(page, 'git add hello.txt'); await command(page, 'git commit -m "核心练习可用"');
  assert.equal(await page.locator('#graph .commit-node').count(), 4);
  await page.locator('#undo-command').click();
  assert.equal(await page.locator('#graph .commit-node').count(), 3);
  await page.locator('#terminal-remote').click(); await command(page, 'git status');
  await page.locator('#restart').click();
  assert.equal(await page.locator('#graph .commit-node').count(), 3);
  await page.locator('#undo-restart').click();
  assert.equal(await page.locator('#terminal-remote').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#head-label').textContent(), '协作者 · main');
});
