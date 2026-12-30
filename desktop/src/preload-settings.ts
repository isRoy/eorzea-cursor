import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopAppSettings, RunnerSnapshot } from './types';

// Sandboxed Electron preload scripts must NOT runtime-require local modules;
// keep channel names inlined as constants matching desktop/src/types.ts IPC.
const CH_GET = 'settings:get';
const CH_UPDATE = 'settings:update';
const CH_RESET = 'settings:reset';
const CH_TRIGGER_SPECIAL = 'settings:trigger-special';
const CH_QUIT = 'settings:quit';
const CH_CHANGED = 'settings:changed';
const CH_STATUS = 'settings:status';

contextBridge.exposeInMainWorld('__eorzeaDesktopSettings', {
  getSettings(): Promise<DesktopAppSettings> {
    return ipcRenderer.invoke(CH_GET);
  },

  updateSettings(patch: Partial<DesktopAppSettings>): Promise<DesktopAppSettings> {
    return ipcRenderer.invoke(CH_UPDATE, patch);
  },

  resetSettings(): Promise<DesktopAppSettings> {
    return ipcRenderer.invoke(CH_RESET);
  },

  triggerSpecial(action: string, payload?: Record<string, unknown>): Promise<void> {
    return ipcRenderer.invoke(CH_TRIGGER_SPECIAL, { action, payload });
  },

  quitApp(): Promise<void> {
    return ipcRenderer.invoke(CH_QUIT);
  },

  onSettingsChanged(listener: (settings: DesktopAppSettings) => void): () => void {
    const handler = (_ev: Electron.IpcRendererEvent, settings: DesktopAppSettings) => {
      listener(settings);
    };
    ipcRenderer.on(CH_CHANGED, handler);
    return () => ipcRenderer.removeListener(CH_CHANGED, handler);
  },

  onStatusUpdate(
    listener: (status: { snapshot: RunnerSnapshot | null; fullscreenHidden: boolean }) => void,
  ): () => void {
    const handler = (
      _ev: Electron.IpcRendererEvent,
      status: { snapshot: RunnerSnapshot | null; fullscreenHidden: boolean },
    ) => {
      listener(status);
    };
    ipcRenderer.on(CH_STATUS, handler);
    return () => ipcRenderer.removeListener(CH_STATUS, handler);
  },
});
