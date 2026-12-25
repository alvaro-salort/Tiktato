import { app, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import { t, type AppLocale } from '../shared/i18n';
import { IPC_CHANNELS } from '../shared/ipc';
import type { UpdateStatus } from '../shared/types';
import type { AppLogger } from './logger';

export interface SetupAutoUpdaterOptions {
  getMainWindow: () => BrowserWindow | null;
  logger?: AppLogger;
  getLocale?: () => AppLocale;
}

export interface UpdaterApi {
  check: () => ReturnType<typeof autoUpdater.checkForUpdates>;
  download: () => ReturnType<typeof autoUpdater.downloadUpdate>;
  install: () => { ok: boolean; error?: string };
  isUpdaterQuitting: () => boolean;
}

export function setupAutoUpdater({
  getMainWindow,
  logger,
  getLocale = () => 'es'
}: SetupAutoUpdaterOptions): UpdaterApi | null {
  const log = logger ?? console;

  if (logger) {
    autoUpdater.logger = logger;
  }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  if (!app.isPackaged || Boolean(process.env.PORTABLE_EXECUTABLE_DIR)) {
    log.info('[updater] app no empaquetada o build portable, auto-update desactivado');
    return null;
  }

  let isUpdaterQuitting = false;
  let updateReady = false;

  const send = (payload: UpdateStatus): void => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.ON_UPDATE_STATUS, payload);
    }
  };

  autoUpdater.on('checking-for-update', () => {
    updateReady = false;
    send({ status: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    send({
      status: 'available',
      version: info.version,
      releaseNotes: info.releaseNotes
    });
  });

  autoUpdater.on('update-not-available', () => {
    send({ status: 'not-available' });
  });

  autoUpdater.on('download-progress', (progress) => {
    send({ status: 'downloading', percent: progress.percent });
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateReady = true;
    send({ status: 'ready', version: info.version });
  });

  autoUpdater.on('error', (err) => {
    updateReady = false;
    log.error('[updater] error', err);
    const message = err instanceof Error ? err.message : String(err);
    send({ status: 'error', message });
  });

  const checkTimer = setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 10_000);
  const checkInterval = setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4 * 60 * 60 * 1000);
  checkTimer.unref?.();
  checkInterval.unref?.();

  return {
    check: () => autoUpdater.checkForUpdates(),
    download: () => autoUpdater.downloadUpdate(),
    install: () => {
      if (!updateReady) {
        return { ok: false, error: t(getLocale(), 'update.notReady') };
      }
      isUpdaterQuitting = true;
      setImmediate(() => autoUpdater.quitAndInstall(true, true));
      return { ok: true };
    },
    isUpdaterQuitting: () => isUpdaterQuitting
  };
}
