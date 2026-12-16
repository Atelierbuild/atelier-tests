// The only things the Atelier site can ask of the Mac app. Nothing else from the Mac is reachable.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('atelierDesktop', {
  platform: process.platform,
  // Unread messages + notifications, for the Dock badge and the menu bar.
  setUnread: (n) => ipcRenderer.send('atelier:unread', Number(n) || 0),
  // A call is ringing.
  attention: () => ipcRenderer.send('atelier:attention'),
  info: () => ipcRenderer.invoke('atelier:info'),
});

// Let the site's styles know it's inside the Mac app (to make room for the window buttons).
window.addEventListener('DOMContentLoaded', () => {
  document.documentElement.classList.add('in-mac-app');
});
