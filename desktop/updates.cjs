const fs = require('node:fs');
const path = require('node:path');
const { app, Menu, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { repository } = require('../package.json');

// 便携包没有安装位置。把安装目录复制到别处时也只提供 ZIP，避免升级另一份安装。
function isInstalledHere() {
  try {
    const location = fs.readFileSync(path.join(process.resourcesPath, 'install-location'), 'utf16le');
    return path.isAbsolute(location) && path.relative(location, path.dirname(app.getPath('exe'))) === '';
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('无法读取安装位置', error.message);
    return false;
  }
}

function enableUpdates(win, home) {
  const installed = isInstalledHere();
  const edition = `${installed ? '安装版' : '便携版'} ${app.getVersion()}`;
  let readyVersion = '';
  let busy = false;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.disableWebInstaller = true;

  const menu = Menu.buildFromTemplate([{ label: '软件更新', submenu: [
    { label: edition, enabled: false },
    { id: 'check-update', label: '检查更新…', click: () => run(true) }
  ] }]);
  Menu.setApplicationMenu(menu);
  const action = menu.getMenuItemById('check-update');

  // 只接受本窗口中实验室主页面的请求。菜单、按钮和启动检查共用同一次下载及重启状态。
  const contents = win.webContents;
  function fromHome(event) {
    return event.senderFrame === contents.mainFrame && event.senderFrame.url === home;
  }
  function syncButton() {
    if (win.isDestroyed() || contents.getURL() !== home) return;
    const idleLabel = readyVersion ? '重启并更新' : '检查更新';
    contents.send('updates:state', {
      enabled: action.enabled, label: action.enabled ? idleLabel : action.label,
      description: `${edition} · ${action.label}`
    });
  }
  contents.ipc.on('updates:ready', event => { if (fromHome(event)) syncButton(); });
  contents.ipc.on('updates:check', event => { if (fromHome(event)) void run(true); });

  async function confirm(message, detail, accept) {
    if (win.isDestroyed()) return false;
    const { response } = await dialog.showMessageBox(win, {
      type: 'info', title: '软件更新', message, detail, buttons: ['继续练习', accept],
      defaultId: 0, cancelId: 0, noLink: true
    });
    return response === 1 && !win.isDestroyed();
  }

  // 下载和重启分别确认。推迟重启后保留菜单入口，普通关闭窗口不会触发安装。
  async function run(manual) {
    if (busy || win.isDestroyed()) return;
    busy = true;
    action.enabled = false;
    action.label = '正在检查更新…';
    syncButton();
    let reportError = manual;
    let idleLabel = '检查更新…';
    try {
      if (!readyVersion) {
        const result = await autoUpdater.checkForUpdates();
        if (!result || win.isDestroyed()) return;
        if (!result.isUpdateAvailable) {
          idleLabel = '已是最新版本 · 再次检查';
          if (manual) {
            await dialog.showMessageBox(win, { type: 'info', title: '软件更新', message: '当前已是最新版本',
              detail: edition, buttons: ['知道了'] });
          }
          return;
        }
        const version = result.updateInfo.version;
        if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('更新源未提供正式版本号');
        idleLabel = `发现 ${version} · 查看更新…`;
        if (!installed) {
          if (await confirm(`便携版 ${version} 已发布`, '下载新版 ZIP，完整解压到新目录即可使用。', '下载新版 ZIP')) {
            reportError = true;
            await shell.openExternal(`${repository}/releases/download/v${version}/GitPlayground-${version}-win-x64-portable.zip`);
          }
          return;
        }
        if (!await confirm(`安装版 ${version} 已发布`, '可以在练习时下载。下载完成后，由你决定何时重启。', '下载更新')) return;
        reportError = true;
        action.label = `正在下载 ${version}…`;
        syncButton();
        await autoUpdater.downloadUpdate();
        readyVersion = version;
      }
      if (await confirm(`${readyVersion} 已就绪`, '重启会结束本轮练习。若要留存记录，请先复制命令历史。', '重启并更新')) {
        autoUpdater.quitAndInstall(true, true);
      }
    } catch (error) {
      console.warn('软件更新未完成', error.message);
      idleLabel = '更新未完成 · 重试…';
      if (reportError && !win.isDestroyed()) {
        await dialog.showMessageBox(win, { type: 'warning', title: '软件更新', message: '更新未完成',
          detail: '你可以继续离线练习，稍后从「软件更新」重试。', buttons: ['知道了'] });
      }
    } finally {
      busy = false;
      action.label = readyVersion ? `重启并更新到 ${readyVersion}…` : idleLabel;
      action.enabled = true;
      syncButton();
    }
  }

  // 首次自动检查在窗口显示后启动。后台检查失败时，用户仍可继续练习或手动重试。
  return () => run(false);
}

module.exports = { enableUpdates };
