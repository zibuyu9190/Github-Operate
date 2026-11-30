const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const webRoot = path.join(__dirname, '..', 'webui');
const home = pathToFileURL(path.join(webRoot, 'index.html')).href;
const manuals = new Set(['git-scm.com', 'learn.microsoft.com']);

// 两端共享 webui 下的静态资源。渲染进程只能访问这个目录，更新网络请求留在主进程。
function isBundledResource(address) {
  try {
    const file = fileURLToPath(address);
    const relative = path.relative(webRoot, file);
    return relative !== '' && !relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative);
  } catch {
    return false;
  }
}

// 手册中用户点开的官方 HTTPS 文档交给系统浏览器；网页不能创建新的桌面窗口。
function isManual(address) {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && manuals.has(url.hostname) && !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

app.whenReady().then(async () => {
  app.setAppUserModelId('io.github.zibuyu9190.gitplayground');
  Menu.setApplicationMenu(null);
  // 内存会话隔离桌面练习。复制历史只需要向剪贴板写入文本。
  const practice = session.fromPartition('practice');
  practice.setPermissionRequestHandler((contents, permission, callback) => {
    callback(contents?.getURL() === home && permission === 'clipboard-sanitized-write');
  });
  practice.setPermissionCheckHandler((contents, permission) =>
    contents?.getURL() === home && permission === 'clipboard-sanitized-write');
  practice.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isBundledResource(details.url) && !details.url.startsWith('data:image/') });
  });

  const supportsUpdates = app.isPackaged && process.platform === 'win32';
  const win = new BrowserWindow({
    title: 'Git 图解实验室',
    width: 1440,
    height: 920,
    backgroundColor: '#ffffff',
    show: false,
    webPreferences: {
      session: practice, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
      preload: supportsUpdates ? path.join(__dirname, 'preload.cjs') : undefined
    }
  });
  win.webContents.on('will-navigate', event => {
    if (event.url !== home) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isManual(url)) shell.openExternal(url).catch(error => console.error('无法打开官方手册', error));
    return { action: 'deny' };
  });
  // 预加载脚本会在页面就绪时请求按钮状态，先接入更新处理，再加载页面。
  const checkOnStartup = supportsUpdates && require('./updates.cjs').enableUpdates(win, home);
  await win.loadURL(home);
  win.show();
  if (checkOnStartup) checkOnStartup();
}).catch(error => {
  require('electron').dialog.showErrorBox('Git 图解实验室启动失败', error.message);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
