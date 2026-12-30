/**
 * Win32 overlay window hardening helpers:
 * - Adds WS_EX_TOOLWINDOW so Windows Show Desktop (Win+D) does not minimize/hide the pet.
 * - Gently restores and re-asserts HWND_TOPMOST without stealing focus if Windows drops Z-order.
 */

interface Win32OverlayApi {
  GetWindowLongW(hwnd: bigint, nIndex: number): number;
  SetWindowLongW(hwnd: bigint, nIndex: number, dwNewLong: number): number;
  SetWindowPos(
    hwnd: bigint,
    hWndInsertAfter: bigint,
    x: number,
    y: number,
    cx: number,
    cy: number,
    uFlags: number,
  ): boolean;
  IsIconic(hwnd: bigint): boolean;
  ShowWindow(hwnd: bigint, nCmdShow: number): boolean;
}

const GWL_EXSTYLE = -20;
const WS_EX_TOPMOST = 0x00000008;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;

// HWND_TOPMOST = (HWND)-1
const HWND_TOPMOST = -1n;

const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const SWP_FRAMECHANGED = 0x0020;
const SWP_NOOWNERZORDER = 0x0200;
const SW_SHOWNOACTIVATE = 4;

let api: Win32OverlayApi | null = null;
let initialized = false;

function initOverlayApi(): void {
  if (initialized) return;
  initialized = true;
  if (process.platform !== 'win32') return;

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi') as {
      load: (lib: string) => { func: (sig: string) => (...args: never[]) => unknown };
    };
    const user32 = koffi.load('user32.dll');
    api = {
      GetWindowLongW: user32.func(
        'long __stdcall GetWindowLongW(intptr_t hwnd, int nIndex)',
      ) as Win32OverlayApi['GetWindowLongW'],
      SetWindowLongW: user32.func(
        'long __stdcall SetWindowLongW(intptr_t hwnd, int nIndex, long dwNewLong)',
      ) as Win32OverlayApi['SetWindowLongW'],
      SetWindowPos: user32.func(
        'bool __stdcall SetWindowPos(intptr_t hwnd, intptr_t hWndInsertAfter, int X, int Y, int cx, int cy, uint32_t uFlags)',
      ) as Win32OverlayApi['SetWindowPos'],
      IsIconic: user32.func(
        'bool __stdcall IsIconic(intptr_t hwnd)',
      ) as Win32OverlayApi['IsIconic'],
      ShowWindow: user32.func(
        'bool __stdcall ShowWindow(intptr_t hwnd, int nCmdShow)',
      ) as Win32OverlayApi['ShowWindow'],
    };
  } catch {
    api = null;
  }
}

function readHwnd(nativeHandle: Buffer): bigint {
  return nativeHandle.length >= 8
    ? nativeHandle.readBigInt64LE(0)
    : BigInt(nativeHandle.readInt32LE(0));
}

export function applyOverlayToolWindowStyle(nativeHandle: Buffer): void {
  initOverlayApi();
  if (!api) return;
  try {
    const hwnd = readHwnd(nativeHandle);
    const cur = api.GetWindowLongW(hwnd, GWL_EXSTYLE);
    const next = cur | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST;
    if (next !== cur) {
      api.SetWindowLongW(hwnd, GWL_EXSTYLE, next);
      api.SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        0,
        0,
        0,
        0,
        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_NOOWNERZORDER,
      );
    }
  } catch {
    // Non-fatal on unsupported platforms
  }
}

export function ensureOverlayTopmost(nativeHandle: Buffer): void {
  initOverlayApi();
  if (!api) return;
  try {
    const hwnd = readHwnd(nativeHandle);
    if (api.IsIconic(hwnd)) {
      api.ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    }
    api.SetWindowPos(
      hwnd,
      HWND_TOPMOST,
      0,
      0,
      0,
      0,
      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
    );
  } catch {
    // ignore
  }
}
