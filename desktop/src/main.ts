import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  protocol,
  screen,
  Tray,
  type Display,
  type MenuItemConstructorOptions,
} from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isFullscreenAppActive } from './fullscreenCheck';
import { GlobalMouseHook } from './inputHook';
import { SettingsStore } from './store';
import {
  DAMAGE_MODE_CYCLE,
  DAMAGE_MODE_LABELS,
  IPC,
  type DamageNumberMode,
  type DesktopAppSettings,
  type HostEvent,
  type RunnerSnapshot,
} from './types';
import { applyOverlayToolWindowStyle, ensureOverlayTopmost } from './win32Overlay';

// Allow Web Audio procedural sheep sounds inside the click-through overlay without DOM gesture lock
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const SINGLE_INSTANCE = app.requestSingleInstanceLock();
if (!SINGLE_INSTANCE) {
  app.quit();
}

const isAutoStart = process.argv.includes('--autostart');

let store: SettingsStore;
let overlayWin: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let mouseHook: GlobalMouseHook | null = null;
let fullscreenTimer: NodeJS.Timeout | null = null;
let topmostGuardTimer: NodeJS.Timeout | null = null;

let activeDisplayId = -1;
let overlayBounds = { x: 0, y: 0, width: 1280, height: 720 };
let fullscreenHidden = false;
let latestSnapshot: RunnerSnapshot | null = null;
let isQuitting = false;

function getWebDistDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'web-dist');
  }
  return path.resolve(__dirname, '..', '..', 'web', 'dist');
}

function getAssetsDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets');
  }
  return path.resolve(__dirname, '..', 'assets');
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function registerAppProtocol(): void {
  const distDir = path.resolve(getWebDistDir());
  protocol.handle('app', async (request) => {
    try {
      const url = new URL(request.url);
      const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'overlay.html';
      const targetPath = path.resolve(distDir, relPath);
      if (targetPath !== distDir && !targetPath.startsWith(distDir + path.sep)) {
        return new Response('Forbidden', { status: 403 });
      }
      const data = await fs.promises.readFile(targetPath);
      const ext = path.extname(targetPath).toLowerCase();
      return new Response(data, {
        status: 200,
        headers: { 'content-type': MIME_TYPES[ext] ?? 'application/octet-stream' },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });
}

function loadPage(win: BrowserWindow, htmlFile: string): void {
  const devUrl = process.env.EORZEA_DEV_URL;
  if (devUrl) {
    void win.loadURL(`${devUrl.replace(/\/$/, '')}/${htmlFile}`);
  } else {
    void win.loadURL(`app://eorzea/${htmlFile}`);
  }
}

function getOverlayBoundsForDisplay(display: Display): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  // Use workArea so Yan stays cleanly above the Windows taskbar without intruding on taskbar icons
  return {
    x: display.workArea.x,
    y: display.workArea.y,
    width: display.workArea.width,
    height: Math.max(200, display.workArea.height),
  };
}

function syncOverlayDisplay(display: Display): void {
  activeDisplayId = display.id;
  overlayBounds = getOverlayBoundsForDisplay(display);
  if (overlayWin && !overlayWin.isDestroyed()) {
    // Double setBounds avoids Electron's single-pass mixed-DPI sizing quirk on Windows multi-monitor switches
    overlayWin.setBounds(overlayBounds, false);
    overlayWin.setBounds(overlayBounds, false);
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    dispatchHostEvent({
      type: 'resize',
      width: overlayBounds.width,
      height: overlayBounds.height,
      dpr: Math.min(display.scaleFactor || 1, 2.5),
      timestamp: performance.now(),
    });
  }
}

function ensureOverlayOnCursorDisplay(dipX: number, dipY: number): void {
  const display = screen.getDisplayNearestPoint({ x: dipX, y: dipY });
  if (display.id !== activeDisplayId) {
    syncOverlayDisplay(display);
  }
}

function isOverlayEffectivelyVisible(): boolean {
  const s = store.get();
  return !s.paused && !fullscreenHidden;
}

function applyOverlayVisibility(): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  if (isOverlayEffectivelyVisible()) {
    if (!overlayWin.isVisible()) {
      overlayWin.showInactive();
    }
    overlayWin.setIgnoreMouseEvents(true, { forward: false });
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    ensureOverlayTopmost(overlayWin.getNativeWindowHandle());
  } else if (overlayWin.isVisible()) {
    overlayWin.hide();
  }
}

function createOverlayWindow(): void {
  const cursorPt = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursorPt);
  activeDisplayId = display.id;
  overlayBounds = getOverlayBoundsForDisplay(display);

  overlayWin = new BrowserWindow({
    x: overlayBounds.x,
    y: overlayBounds.y,
    width: overlayBounds.width,
    height: overlayBounds.height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    focusable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload-overlay.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  overlayWin.setIgnoreMouseEvents(true, { forward: false });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  applyOverlayToolWindowStyle(overlayWin.getNativeWindowHandle());

  overlayWin.once('ready-to-show', () => {
    applyOverlayVisibility();
    // Seed initial cursor position so the sheep greets near the pointer immediately
    const pt = screen.getCursorScreenPoint();
    dispatchHostEvent({
      type: 'move',
      x: pt.x - overlayBounds.x,
      y: pt.y - overlayBounds.y,
      timestamp: performance.now(),
    });
  });

  loadPage(overlayWin, 'overlay.html');
}

function openSettingsWindow(): void {
  if (settingsWin && !settingsWin.isDestroyed()) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.show();
    settingsWin.focus();
    return;
  }

  const iconPath = path.join(getAssetsDir(), 'icon.png');
  const workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const targetHeight = Math.min(760, Math.max(580, workArea.height - 64));
  settingsWin = new BrowserWindow({
    width: 460,
    height: targetHeight,
    minWidth: 380,
    minHeight: 520,
    title: 'Eorzea Cursor · 设置',
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-settings.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.setMenu(null);

  settingsWin.once('ready-to-show', () => {
    settingsWin?.show();
    pushStatusToSettings();
  });

  settingsWin.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      settingsWin?.hide();
    }
  });

  settingsWin.on('closed', () => {
    settingsWin = null;
  });

  loadPage(settingsWin, 'settings.html');
}

function dispatchHostEvent(event: HostEvent): void {
  if (!overlayWin || overlayWin.isDestroyed() || !isOverlayEffectivelyVisible()) return;
  overlayWin.webContents.send(IPC.OVERLAY_HOST_EVENT, event);
}

function sendSpecialAction(action: string, payload?: Record<string, unknown>): void {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  overlayWin.webContents.send(IPC.OVERLAY_SPECIAL_ACTION, { action, payload });
}

function pushStatusToSettings(): void {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  settingsWin.webContents.send(IPC.SETTINGS_STATUS, {
    snapshot: latestSnapshot,
    fullscreenHidden,
  });
}

function applyLaunchAtLogin(enabled: boolean): void {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: ['--autostart'],
    });
  } catch {
    // ignore OS policy errors
  }
}

function broadcastSettings(next: DesktopAppSettings): void {
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.webContents.send(IPC.OVERLAY_SETTINGS_CHANGED, next);
  }
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send(IPC.SETTINGS_CHANGED, next);
  }
  applyOverlayVisibility();
  applyLaunchAtLogin(next.launchAtLogin);
  rebuildTrayMenu();
  pushStatusToSettings();
}

function updateSettings(patch: Partial<DesktopAppSettings>): DesktopAppSettings {
  const next = store.update(patch);
  broadcastSettings(next);
  return next;
}

function cycleDamageMode(): void {
  const current = store.get().damageNumberMode;
  const idx = DAMAGE_MODE_CYCLE.indexOf(current);
  const nextMode: DamageNumberMode = DAMAGE_MODE_CYCLE[(idx + 1) % DAMAGE_MODE_CYCLE.length];
  updateSettings({ damageNumberMode: nextMode });
  sendSpecialAction('toast', {
    text: `伤害飘字：${DAMAGE_MODE_LABELS[nextMode]}`,
    urgent: nextMode === 'always',
  });
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const s = store.get();

  const damageSubmenu: MenuItemConstructorOptions[] = DAMAGE_MODE_CYCLE.map((mode) => ({
    label: DAMAGE_MODE_LABELS[mode],
    type: 'radio',
    checked: s.damageNumberMode === mode,
    click: () => {
      updateSettings({ damageNumberMode: mode });
      sendSpecialAction('toast', { text: `伤害飘字：${DAMAGE_MODE_LABELS[mode]}` });
    },
  }));

  const skinSubmenu: MenuItemConstructorOptions[] = [
    { id: 'classic', label: '经典零式羊 (M6S)' },
    { id: 'sugar', label: '糖糖绘本羊' },
    { id: 'roast', label: '狂暴烤全羊' },
  ].map((skin) => ({
    label: skin.label,
    type: 'radio',
    checked: s.variantId === skin.id,
    click: () => {
      updateSettings({ variantId: skin.id });
      sendSpecialAction('baa');
    },
  }));

  const menu = Menu.buildFromTemplate([
    {
      label: '打开设置面板',
      click: () => openSettingsWindow(),
    },
    {
      label: s.paused ? '恢复显示羊羊 (Ctrl+Alt+Y)' : '暂停并隐藏羊羊 (Ctrl+Alt+Y)',
      click: () => updateSettings({ paused: !s.paused }),
    },
    { type: 'separator' },
    {
      label: `伤害数字飘字：${DAMAGE_MODE_LABELS[s.damageNumberMode]}`,
      submenu: damageSubmenu,
    },
    {
      label: '羊羊皮肤',
      submenu: skinSubmenu,
    },
    {
      label: '对话气泡',
      type: 'checkbox',
      checked: s.showBubbles,
      click: (item) => updateSettings({ showBubbles: item.checked }),
    },
    {
      label: '松鼠贴贴彩蛋',
      type: 'checkbox',
      checked: s.enableSquirrel,
      click: (item) => updateSettings({ enableSquirrel: item.checked }),
    },
    {
      label: '合成音效',
      type: 'checkbox',
      checked: s.soundEnabled,
      click: (item) => updateSettings({ soundEnabled: item.checked }),
    },
    { type: 'separator' },
    {
      label: '放一只松鼠（贴贴强化）',
      enabled: s.enableSquirrel,
      click: () => sendSpecialAction('summon_mu'),
    },
    {
      label: '团灭重开（重置强化）',
      click: () => sendSpecialAction('calm_yan'),
    },
    {
      label: '咩一声',
      click: () => sendSpecialAction('baa'),
    },
    { type: 'separator' },
    {
      label: '全屏应用/游戏自动隐藏',
      type: 'checkbox',
      checked: s.autoHideFullscreen,
      click: (item) => updateSettings({ autoHideFullscreen: item.checked }),
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: s.launchAtLogin,
      click: (item) => updateSettings({ launchAtLogin: item.checked }),
    },
    { type: 'separator' },
    {
      label: '退出 Eorzea Cursor',
      click: () => quitApplication(),
    },
  ]);

  tray.setContextMenu(menu);
  tray.setToolTip(
    s.paused
      ? 'Eorzea Cursor · 已暂停（点击打开设置）'
      : `Eorzea Cursor · M6S 零式羊（伤害飘字：${DAMAGE_MODE_LABELS[s.damageNumberMode]}）`,
  );
}

function createTray(): void {
  const trayIconPath = path.join(getAssetsDir(), 'tray-icon.png');
  const icon = nativeImage.createFromPath(trayIconPath);
  tray = new Tray(icon);
  tray.on('click', () => openSettingsWindow());
  tray.on('double-click', () => openSettingsWindow());
  rebuildTrayMenu();
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC.OVERLAY_GET_SETTINGS, () => store.get());

  ipcMain.on(IPC.OVERLAY_SNAPSHOT, (_ev, snap: RunnerSnapshot) => {
    latestSnapshot = snap;
    pushStatusToSettings();
  });

  ipcMain.handle(IPC.SETTINGS_GET, () => store.get());

  ipcMain.handle(IPC.SETTINGS_UPDATE, (_ev, patch: Partial<DesktopAppSettings>) => {
    return updateSettings(patch);
  });

  ipcMain.handle(IPC.SETTINGS_RESET, () => {
    const next = store.reset();
    broadcastSettings(next);
    return next;
  });

  ipcMain.handle(
    IPC.SETTINGS_TRIGGER_SPECIAL,
    (_ev, data: { action: string; payload?: Record<string, unknown> }) => {
      sendSpecialAction(data.action, data.payload);
    },
  );

  ipcMain.handle(IPC.SETTINGS_QUIT, () => {
    quitApplication();
  });
}

function registerGlobalShortcuts(): void {
  globalShortcut.register('CommandOrControl+Alt+Y', () => {
    const cur = store.get();
    updateSettings({ paused: !cur.paused });
  });

  globalShortcut.register('CommandOrControl+Alt+D', () => {
    cycleDamageMode();
  });
}

function startMouseHook(): void {
  mouseHook = new GlobalMouseHook({
    onMove(dipX, dipY, timestamp) {
      if (!isOverlayEffectivelyVisible()) return;
      ensureOverlayOnCursorDisplay(dipX, dipY);
      dispatchHostEvent({
        type: 'move',
        x: dipX - overlayBounds.x,
        y: dipY - overlayBounds.y,
        timestamp,
      });
    },
    onDown(button, dipX, dipY, timestamp) {
      if (!isOverlayEffectivelyVisible()) return;
      ensureOverlayOnCursorDisplay(dipX, dipY);
      dispatchHostEvent({
        type: 'down',
        button,
        x: dipX - overlayBounds.x,
        y: dipY - overlayBounds.y,
        timestamp,
      });
    },
    onUp(button, dipX, dipY, timestamp) {
      if (!isOverlayEffectivelyVisible()) return;
      ensureOverlayOnCursorDisplay(dipX, dipY);
      dispatchHostEvent({
        type: 'up',
        button,
        x: dipX - overlayBounds.x,
        y: dipY - overlayBounds.y,
        timestamp,
      });
    },
    onWheel(deltaY, dipX, dipY, timestamp) {
      if (!isOverlayEffectivelyVisible()) return;
      ensureOverlayOnCursorDisplay(dipX, dipY);
      dispatchHostEvent({
        type: 'wheel',
        deltaX: 0,
        deltaY,
        x: dipX - overlayBounds.x,
        y: dipY - overlayBounds.y,
        timestamp,
      });
    },
  });
  mouseHook.start();
}

function startFullscreenMonitor(): void {
  fullscreenTimer = setInterval(() => {
    const s = store.get();
    const shouldHide = s.autoHideFullscreen && !s.paused && isFullscreenAppActive();
    if (shouldHide !== fullscreenHidden) {
      fullscreenHidden = shouldHide;
      applyOverlayVisibility();
      pushStatusToSettings();
    }
  }, 1200);

  // Periodically keep overlay resilient against Win+D (Show Desktop) & Z-order drops
  topmostGuardTimer = setInterval(() => {
    if (!overlayWin || overlayWin.isDestroyed() || !isOverlayEffectivelyVisible()) return;
    if (!overlayWin.isVisible()) {
      overlayWin.showInactive();
    }
    ensureOverlayTopmost(overlayWin.getNativeWindowHandle());
  }, 2200);
}

function watchDisplayChanges(): void {
  const refresh = () => {
    const pt = screen.getCursorScreenPoint();
    syncOverlayDisplay(screen.getDisplayNearestPoint(pt));
  };
  screen.on('display-metrics-changed', refresh);
  screen.on('display-added', refresh);
  screen.on('display-removed', refresh);
}

function quitApplication(): void {
  if (isQuitting) return;
  isQuitting = true;
  if (fullscreenTimer) {
    clearInterval(fullscreenTimer);
    fullscreenTimer = null;
  }
  if (topmostGuardTimer) {
    clearInterval(topmostGuardTimer);
    topmostGuardTimer = null;
  }
  mouseHook?.stop();
  globalShortcut.unregisterAll();
  tray?.destroy();
  tray = null;
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.destroy();
  }
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.destroy();
  }
  app.quit();
}

app.on('second-instance', () => {
  openSettingsWindow();
});

app.on('window-all-closed', () => {
  // Keep running in system tray until explicitly quit
});

app.on('before-quit', () => {
  isQuitting = true;
  mouseHook?.stop();
  globalShortcut.unregisterAll();
});

void app.whenReady().then(() => {
  registerAppProtocol();
  store = new SettingsStore();
  registerIpcHandlers();
  createOverlayWindow();
  createTray();
  registerGlobalShortcuts();
  startMouseHook();
  startFullscreenMonitor();
  watchDisplayChanges();

  // Manual launch opens the clean Settings window so controls are immediately discoverable.
  // Closing it simply minimizes to tray while Yan stays on desktop.
  if (!isAutoStart && !process.argv.includes('--tray-only')) {
    openSettingsWindow();
  }
});
