const { ipcRenderer } = require('electron');

// 桌面窗口独享标题栏。版本与操作状态由主进程提供，网页不接触 Electron API。
window.addEventListener('DOMContentLoaded', () => {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = '../desktop/app-menu.css';
  document.head.append(style);
  const bar = document.createElement('div');
  bar.className = 'desktop-titlebar';
  bar.innerHTML = `
    <button type="button" id="desktop-menu-trigger" aria-haspopup="menu" popovertarget="desktop-menu">Git 图解实验室</button>
    <div id="desktop-menu" role="menu" aria-labelledby="desktop-menu-trigger" popover="auto">
      <div class="desktop-version" id="desktop-version"><span></span><small></small></div>
      <button type="button" role="menuitem" id="desktop-check-update" aria-describedby="desktop-version"
        aria-disabled="true" tabindex="-1" autofocus>检查更新</button>
    </div>`;
  document.body.prepend(bar);
  const trigger = bar.querySelector('#desktop-menu-trigger');
  const menu = bar.querySelector('#desktop-menu');
  const action = bar.querySelector('#desktop-check-update');
  const version = bar.querySelector('.desktop-version span');
  const edition = bar.querySelector('.desktop-version small');

  // 弹层由 Chromium 处理外部点击、Escape 和焦点恢复。方向键也可从标题进入菜单。
  trigger.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      menu.showPopover({ source: trigger });
      action.focus();
    }
  });
  bar.addEventListener('focusout', event => {
    if (event.relatedTarget && !bar.contains(event.relatedTarget)) menu.hidePopover();
  });
  window.addEventListener('blur', () => menu.hidePopover());
  action.addEventListener('click', () => {
    if (action.getAttribute('aria-disabled') === 'true') return;
    menu.hidePopover();
    trigger.focus();
    ipcRenderer.send('updates:check');
  });
  ipcRenderer.on('updates:state', (_event, state) => {
    version.textContent = `版本 ${state.version}`;
    edition.textContent = state.edition;
    action.setAttribute('aria-disabled', String(!state.enabled));
    action.textContent = state.label;
    action.title = state.description;
  });
  ipcRenderer.send('updates:ready');
}, { once: true });
