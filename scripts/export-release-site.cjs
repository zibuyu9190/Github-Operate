const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');
const manifest = require('../package.json');

// 在同一次 Windows 构建中逐文件核对源码与桌面资源，Pages 直接采用通过核对的成品字节。
const [archive, destination] = process.argv.slice(2);
if (!archive || !destination) throw new Error('用法：node scripts/export-release-site.cjs app.asar 新站点目录');
const source = path.join(__dirname, '..', 'webui');
const sourceFiles = fs.readdirSync(source, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(source, path.join(entry.parentPath, entry.name)))
  .filter(name => !name.startsWith('tests' + path.sep));
const packedFiles = asar.listPackage(archive)
  .map(name => name.slice(1))
  .filter(name => name.startsWith('webui' + path.sep) && !('files' in asar.statFile(archive, name)))
  .map(name => path.relative('webui', name));
assert.deepEqual(packedFiles.sort(), sourceFiles.sort(), '桌面包与网页版的资源列表不一致');
assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, manifest.version);

fs.mkdirSync(destination);
for (const name of packedFiles) {
  const bytes = asar.extractFile(archive, path.join('webui', name));
  assert.ok(bytes.equals(fs.readFileSync(path.join(source, name))), `桌面包与源码内容不一致：${name}`);
  const file = path.join(destination, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}
const index = fs.readFileSync(path.join(destination, 'index.html'), 'utf8');
for (const [, asset] of index.matchAll(/(?:href|src)="([^":?#]+\.(?:css|js))"/g)) {
  assert.ok(fs.statSync(path.join(destination, asset)).isFile(), `缺少网页资源 ${asset}`);
}
console.log(`已从桌面版 ${manifest.version} 导出并核对 ${packedFiles.length} 个网页文件`);
