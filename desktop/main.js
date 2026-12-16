// Atelier for Mac.
//
// A native window around the live Atelier site, so every update you deploy shows up here
// straight away. On top of the site it adds what a browser tab can't:
//   - an unread count on the Dock icon and a menu bar icon
//   - a keyboard shortcut (⌥⌘A) that brings Atelier forward from anywhere
//   - Open at Login, and proper Mac menus (with ⌘1–⌘4 to jump between sections)
//   - links to other sites open in your normal browser
// Working offline is handled by the site itself (its service worker), so it works here too.
const { app, BrowserWindow, Menu, Tray, shell, nativeImage, globalShortcut, ipcMain, session, nativeTheme, Notification } = require('electron');
const path = require('path');
const fs = require('fs');

const HOME = process.env.ATELIER_URL || 'https://atelier.atlcandela.name.ng';
const ORIGIN = new URL(HOME).origin;
const SHORTCUT = 'Alt+CommandOrControl+A';

// The app isn't signed with a paid Apple developer certificate, so every new version looks like a
// different app to macOS, which then asks again and again for the "Atelier Safe Storage" keychain
// item Chromium uses to encrypt its cookies. Without the keychain there's nothing to ask for.
app.commandLine.appendSwitch('use-mock-keychain');

let win = null;
let tray = null;
let unread = 0;
let quitting = false;

// One Atelier at a time: opening it again just brings the window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => show());
}

// Remember where the window was.
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadBounds() {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return { width: 1360, height: 880 };
  }
}
let boundsTimer = null;
// Moving or resizing the window fires many times a second: write the position once it settles.
function saveBoundsSoon() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(saveBounds, 600);
}
function saveBounds() {
  if (!win || win.isDestroyed() || win.isFullScreen()) return;
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(win.getBounds()));
  } catch {}
}

const isOurs = (url) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 380,
    minHeight: 520,
    show: false,
    title: 'Atelier',
    titleBarStyle: 'hiddenInset', // traffic lights sit on top of Atelier's own sidebar
    trafficLightPosition: { x: 16, y: 18 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0b0d' : '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  win.loadURL(HOME + '/?source=mac');
  win.once('ready-to-show', () => win.show());

  // Other websites open in your browser; Atelier pages stay here.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isOurs(url)) {
      e.preventDefault();
      if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    }
  });

  // Closing the window keeps Atelier running (like Messages or Slack), so calls still ring.
  win.on('close', (e) => {
    saveBounds();
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('resize', saveBoundsSoon);
  win.on('move', saveBoundsSoon);
}

function show(url) {
  if (!win || win.isDestroyed()) createWindow();
  if (url) win.loadURL(url);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
const go = (p) => show(HOME + p);

// Camera and microphone (calls, voice notes) and notifications, for Atelier only.
function permissions() {
  const allowed = new Set(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen', 'clipboard-read']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
    cb(allowed.has(perm) && isOurs(details.requestingUrl || wc.getURL()));
  });
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && isOurs(origin || (wc && wc.getURL())));
}

// ---------- Unread count: Dock badge and menu bar ----------
function setUnread(n) {
  unread = Math.max(0, Number(n) || 0);
  app.dock?.setBadge(unread ? (unread > 99 ? '99+' : String(unread)) : '');
  if (tray) {
    tray.setTitle(unread ? ` ${unread > 99 ? '99+' : unread}` : '');
    tray.setToolTip(unread ? `Atelier · ${unread} unread` : 'Atelier');
  }
}
ipcMain.on('atelier:unread', (_e, n) => setUnread(n));
ipcMain.on('atelier:attention', () => {
  // A call is ringing: bounce the Dock icon until you look.
  if (!win || !win.isFocused()) app.dock?.bounce('critical');
});
ipcMain.handle('atelier:info', () => ({ version: app.getVersion(), platform: process.platform, openAtLogin: app.getLoginItemSettings().openAtLogin, shortcut: '⌥⌘A' }));

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setToolTip('Atelier');
  const menu = Menu.buildFromTemplate([
    { label: 'Open Atelier', accelerator: SHORTCUT, click: () => show() },
    { type: 'separator' },
    { label: 'Messages', click: () => go('/conversations.html') },
    { label: 'Projects', click: () => go('/projects.html') },
    { label: 'Storm', click: () => go('/storm.html') },
    { label: 'New Project…', click: () => go('/new-project.html') },
    { type: 'separator' },
    { label: 'Quit Atelier', click: () => app.quit() },
  ]);
  tray.on('click', () => (win && win.isVisible() && win.isFocused() ? win.hide() : show()));
  tray.on('right-click', () => tray.popUpContextMenu(menu));
  setUnread(unread);
}

// ---------- Menus ----------
function buildMenu() {
  const openAtLogin = app.getLoginItemSettings().openAtLogin;
  const template = [
    {
      label: 'Atelier',
      submenu: [
        { role: 'about', label: 'About Atelier' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => go('/settings.html') },
        {
          label: 'Open at Login',
          type: 'checkbox',
          checked: openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked, openAsHidden: false });
          },
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', label: 'Hide Atelier' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Atelier' },
      ],
    },
    {
      label: 'File',
      submenu: [
        { label: 'New Project…', accelerator: 'CommandOrControl+N', click: () => go('/new-project.html') },
        { label: 'New Message', accelerator: 'Shift+CommandOrControl+N', click: () => go('/conversations.html?new=1') },
        {
          label: 'Search Atelier',
          accelerator: 'CommandOrControl+K',
          click: () => {
            show();
            win.webContents.executeJavaScript("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))").catch(() => {});
          },
        },
        { type: 'separator' },
        { role: 'close', label: 'Close Window' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Home', accelerator: 'CommandOrControl+1', click: () => go('/') },
        { label: 'Projects', accelerator: 'CommandOrControl+2', click: () => go('/projects.html') },
        { label: 'Messages', accelerator: 'CommandOrControl+3', click: () => go('/conversations.html') },
        { label: 'Storm', accelerator: 'CommandOrControl+4', click: () => go('/storm.html') },
        { type: 'separator' },
        { label: 'Back', accelerator: 'CommandOrControl+[', click: () => win && win.webContents.navigationHistory.canGoBack() && win.webContents.navigationHistory.goBack() },
        { label: 'Forward', accelerator: 'CommandOrControl+]', click: () => win && win.webContents.navigationHistory.canGoForward() && win.webContents.navigationHistory.goForward() },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Atelier Help', click: () => go('/help.html') },
        { label: 'Open Atelier in Your Browser', click: () => shell.openExternal(win ? win.webContents.getURL() : HOME) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.setAboutPanelOptions({ applicationName: 'Atelier', copyright: '© Atelier Productions', website: HOME });

app.whenReady().then(() => {
  permissions();
  buildMenu();
  createWindow();
  createTray();
  if (!globalShortcut.register(SHORTCUT, () => (win && win.isVisible() && win.isFocused() ? win.hide() : show()))) {
    console.warn('Shortcut taken by another app:', SHORTCUT);
  }
});
app.on('activate', () => show()); // clicking the Dock icon
app.on('before-quit', () => {
  quitting = true;
  saveBounds();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
// Atelier links from other apps (atelier://…) could be added later; for now only the window.
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (e) => e.preventDefault());
});
