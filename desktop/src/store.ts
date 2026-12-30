import { app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEFAULT_DESKTOP_SETTINGS,
  sanitizeSettings,
  type DesktopAppSettings,
} from './types';

export class SettingsStore {
  private readonly filePath: string;
  private current: DesktopAppSettings;

  constructor() {
    const dir = app.getPath('userData');
    this.filePath = path.join(dir, 'settings.json');
    this.current = this.load();
  }

  get(): DesktopAppSettings {
    return { ...this.current };
  }

  update(patch: Partial<DesktopAppSettings>): DesktopAppSettings {
    this.current = sanitizeSettings(this.current, patch);
    this.save();
    return this.get();
  }

  reset(): DesktopAppSettings {
    this.current = { ...DEFAULT_DESKTOP_SETTINGS };
    this.save();
    return this.get();
  }

  private load(): DesktopAppSettings {
    try {
      if (!fs.existsSync(this.filePath)) {
        return { ...DEFAULT_DESKTOP_SETTINGS };
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DesktopAppSettings>;
      return sanitizeSettings(DEFAULT_DESKTOP_SETTINGS, parsed);
    } catch {
      return { ...DEFAULT_DESKTOP_SETTINGS };
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.current, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal persistence failure; keep in-memory state intact
    }
  }
}
