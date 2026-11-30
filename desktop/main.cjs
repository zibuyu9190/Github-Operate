const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const webRoot = path.join(__dirname, '..', 'webui');
const home = pathToFileURL(path.join(webRoot, 'index.html')).href;
const menuStyle = pathToFileURL(path.join(__dirname, 'app-menu.css')).href;
const manuals = new Set(['git-scm.com', 'learn.microsoft.com']);

// 除桌面菜单样式外，渲染进程仅加载共享网页资源。更新请求留在主进程。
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
    callback({ cancel: !isBundledResource(details.url) && details.url !== menuStyle && !details.url.startsWith('data:image/') });
  });

  const windows = process.platform === 'win32';
  const win = new BrowserWindow({
    title: 'Git 图解实验室',
    width: 1440,
    height: 920,
    backgroundColor: '#ffffff',
    show: false,
    ...(windows && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#f8f9fa', symbolColor: '#40454b', height: 34 }
    }),
    webPreferences: {
      session: practice, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
      preload: windows ? path.join(__dirname, 'preload.cjs') : undefined
    }
  });
  win.webContents.on('will-navigate', event => {
    if (event.url !== home) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isManual(url)) shell.openExternal(url).catch(error => console.error('无法打开官方手册', error));
    return { action: 'deny' };
  });
  // 页面首次打开和刷新都会向主进程读取当前版本及更新状态。
  const checkOnStartup = windows && require('./updates.cjs').enableUpdates(win, home);
  await win.loadURL(home);
  win.show();
  if (checkOnStartup) checkOnStartup();
}).catch(error => {
  require('electron').dialog.showErrorBox('Git 图解实验室启动失败', error.message);
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
