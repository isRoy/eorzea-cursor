import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopAppSettings, HostEvent, RunnerSnapshot } from './types';

// Sandboxed Electron preload scripts must NOT runtime-require local modules;
// keep channel names inlined as constants matching desktop/src/types.ts IPC.
const CH_GET_SETTINGS = 'overlay:get-settings';
const CH_HOST_EVENT = 'overlay:host-event';
const CH_SETTINGS_CHANGED = 'overlay:settings-changed';
const CH_SPECIAL_ACTION = 'overlay:special-action';
const CH_SNAPSHOT = 'overlay:snapshot';

contextBridge.exposeInMainWorld('__eorzeaDesktopOverlay', {
  getInitialSettings(): Promise<DesktopAppSettings> {
    return ipcRenderer.invoke(CH_GET_SETTINGS);
  },

  onHostEvent(listener: (event: HostEvent) => void): () => void {
    const handler = (_ev: Electron.IpcRendererEvent, hostEvent: HostEvent) => {
      listener(hostEvent);
    };
    ipcRenderer.on(CH_HOST_EVENT, handler);
    return () => ipcRenderer.removeListener(CH_HOST_EVENT, handler);
  },

  onSettingsChanged(listener: (settings: DesktopAppSettings) => void): () => void {
    const handler = (_ev: Electron.IpcRendererEvent, settings: DesktopAppSettings) => {
      listener(settings);
    };
    ipcRenderer.on(CH_SETTINGS_CHANGED, handler);
    return () => ipcRenderer.removeListener(CH_SETTINGS_CHANGED, handler);
  },

  onSpecialAction(
    listener: (action: string, payload?: Record<string, unknown>) => void,
  ): () => void {
    const handler = (
      _ev: Electron.IpcRendererEvent,
      data: { action: string; payload?: Record<string, unknown> },
    ) => {
      listener(data.action, data.payload);
    };
    ipcRenderer.on(CH_SPECIAL_ACTION, handler);
    return () => ipcRenderer.removeListener(CH_SPECIAL_ACTION, handler);
  },

  sendSnapshot(snapshot: RunnerSnapshot): void {
    ipcRenderer.send(CH_SNAPSHOT, snapshot);
  },
});
