/**
 * Accurate Windows fullscreen game / fullscreen video detector.
 *
 * Why not bare SHQueryUserNotificationState === QUNS_BUSY (2)?
 * On Windows 11, QUNS_BUSY is frequently false-triggered by Focus Assist,
 * desktop transitions, maximized WinUI apps, and full-screen transparent/shadow
 * helper windows (e.g. PerryShadowWnd).
 *
 * Strategy:
 * 1. QUNS_RUNNING_D3D_FULL_SCREEN (3) -> definite exclusive fullscreen game -> true.
 * 2. QUNS_BUSY (2) or QUNS_PRESENTATION_MODE (4) -> cross-verify GetForegroundWindow():
 *    only return true if the foreground window is visible, NOT a Windows desktop/shell/shadow
 *    class, NOT our own overlay, and its physical rect truly covers the entire monitor
 *    (including taskbar area, distinguishing real fullscreen from normal maximized apps).
 */

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface MonitorInfo {
  cbSize: number;
  rcMonitor: Rect;
  rcWork: Rect;
  dwFlags: number;
}

interface Win32FullscreenApi {
  SHQueryUserNotificationState(stateOut: Int32Array): number;
  GetForegroundWindow(): unknown;
  IsWindowVisible(hwnd: unknown): boolean;
  GetWindowRect(hwnd: unknown, rectOut: Rect): boolean;
  GetClassNameW(hwnd: unknown, buf: Uint16Array, maxCount: number): number;
  GetWindowThreadProcessId(hwnd: unknown, pidOut: Uint32Array): number;
  MonitorFromWindow(hwnd: unknown, flags: number): unknown;
  GetMonitorInfoW(hMonitor: unknown, infoOut: MonitorInfo): boolean;
}

const IGNORED_SHELL_CLASSES = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
  'NotifyIconOverflowWindow',
  'Windows.UI.Core.CoreWindow',
  'MultitaskingViewFrame',
  'XamlExplorerHostIslandWindow',
  'TopLevelWindowForOverflowXamlIsland',
  'PerryShadowWnd',
  'EdgeUiInputTopWndClass',
]);

let api: Win32FullscreenApi | null = null;
let initialized = false;

function initApi(): void {
  if (initialized) return;
  initialized = true;
  if (process.platform !== 'win32') return;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi') as {
      load: (lib: string) => { func: (sig: string) => (...args: never[]) => unknown };
      struct: (name: string, fields: Record<string, unknown>) => unknown;
    };

    const RECT = koffi.struct('EorzeaRect', {
      left: 'long',
      top: 'long',
      right: 'long',
      bottom: 'long',
    });
    koffi.struct('EorzeaMonitorInfo', {
      cbSize: 'uint32_t',
      rcMonitor: RECT,
      rcWork: RECT,
      dwFlags: 'uint32_t',
    });

    const shell32 = koffi.load('shell32.dll');
    const user32 = koffi.load('user32.dll');

    api = {
      SHQueryUserNotificationState: shell32.func(
        'long __stdcall SHQueryUserNotificationState(_Out_ int *pquns)',
      ) as Win32FullscreenApi['SHQueryUserNotificationState'],
      GetForegroundWindow: user32.func(
        'void* __stdcall GetForegroundWindow()',
      ) as Win32FullscreenApi['GetForegroundWindow'],
      IsWindowVisible: user32.func(
        'bool __stdcall IsWindowVisible(void* hwnd)',
      ) as Win32FullscreenApi['IsWindowVisible'],
      GetWindowRect: user32.func(
        'bool __stdcall GetWindowRect(void* hwnd, _Out_ EorzeaRect *rect)',
      ) as Win32FullscreenApi['GetWindowRect'],
      GetClassNameW: user32.func(
        'int __stdcall GetClassNameW(void* hwnd, _Out_ uint16_t *buf, int maxCount)',
      ) as Win32FullscreenApi['GetClassNameW'],
      GetWindowThreadProcessId: user32.func(
        'uint32_t __stdcall GetWindowThreadProcessId(void* hwnd, _Out_ uint32_t *lpdwProcessId)',
      ) as Win32FullscreenApi['GetWindowThreadProcessId'],
      MonitorFromWindow: user32.func(
        'void* __stdcall MonitorFromWindow(void* hwnd, uint32_t dwFlags)',
      ) as Win32FullscreenApi['MonitorFromWindow'],
      GetMonitorInfoW: user32.func(
        'bool __stdcall GetMonitorInfoW(void* hMonitor, _Inout_ EorzeaMonitorInfo *lpmi)',
      ) as Win32FullscreenApi['GetMonitorInfoW'],
    };
  } catch {
    api = null;
  }
}

export function isFullscreenAppActive(): boolean {
  initApi();
  if (!api) return false;

  try {
    const stateOut = new Int32Array(1);
    const hr = api.SHQueryUserNotificationState(stateOut);
    if (hr !== 0) return false;
    const state = stateOut[0];

    // 3 = QUNS_RUNNING_D3D_FULL_SCREEN (true exclusive fullscreen Direct3D game)
    if (state === 3) return true;

    // Only cross-check foreground window when Windows reports QUNS_BUSY (2) or PRESENTATION (4)
    if (state !== 2 && state !== 4) return false;

    const fg = api.GetForegroundWindow();
    if (!fg || !api.IsWindowVisible(fg)) return false;

    // Never hide because of our own settings or overlay process
    const pidOut = new Uint32Array(1);
    api.GetWindowThreadProcessId(fg, pidOut);
    if (pidOut[0] === process.pid) return false;

    // Ignore Windows desktop, taskbar, Start/Shell islands, and full-screen shadow windows
    const clsBuf = new Uint16Array(128);
    const clsLen = api.GetClassNameW(fg, clsBuf, 128);
    const clsName = Buffer.from(clsBuf.buffer, 0, clsLen * 2).toString('utf16le');
    if (!clsName || IGNORED_SHELL_CLASSES.has(clsName)) return false;

    const winRect: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (!api.GetWindowRect(fg, winRect)) return false;

    // MONITOR_DEFAULTTONEAREST = 2
    const hMon = api.MonitorFromWindow(fg, 2);
    if (!hMon) return false;

    const monInfo: MonitorInfo = {
      cbSize: 40,
      rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
      rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
      dwFlags: 0,
    };
    if (!api.GetMonitorInfoW(hMon, monInfo)) return false;

    const m = monInfo.rcMonitor;
    // True fullscreen app covers the entire monitor including the taskbar strip
    return (
      winRect.left <= m.left + 2 &&
      winRect.top <= m.top + 2 &&
      winRect.right >= m.right - 2 &&
      winRect.bottom >= m.bottom - 2
    );
  } catch {
    return false;
  }
}
