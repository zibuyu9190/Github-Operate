const { ipcRenderer } = require('electron');

// 仅桌面窗口装载此脚本。按钮在隔离上下文中收发固定消息，网页无需访问 Electron API。
window.addEventListener('DOMContentLoaded', () => {
  const manual = document.getElementById('help-button');
  if (!manual) return;
  const button = document.createElement('button');
  button.id = 'desktop-check-update';
  button.type = 'button';
  button.className = 'button quiet';
  button.textContent = '检查更新';
  button.disabled = true;
  manual.after(button);
  ipcRenderer.on('updates:state', (_event, state) => {
    button.disabled = !state.enabled;
    button.textContent = state.label;
    button.title = state.description;
  });
  button.addEventListener('click', () => ipcRenderer.send('updates:check'));
  ipcRenderer.send('updates:ready');
}, { once: true });
