import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS, type TiktatoApi, type Unsubscribe } from '../shared/ipc';

function subscribe<T>(channel: string, callback: (payload: T) => void): Unsubscribe {
  const listener = (_event: IpcRendererEvent, payload: T): void => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: TiktatoApi = {
  bootstrap: () => ipcRenderer.invoke(IPC_CHANNELS.APP_BOOTSTRAP),
  updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  saveRules: (rules) => ipcRenderer.invoke(IPC_CHANNELS.RULES_SAVE, rules),
  importSound: () => ipcRenderer.invoke(IPC_CHANNELS.SOUND_IMPORT),
  deleteSound: (soundId) => ipcRenderer.invoke(IPC_CHANNELS.SOUND_DELETE, soundId),
  refreshGifts: () => ipcRenderer.invoke(IPC_CHANNELS.GIFTS_REFRESH),
  connect: (payload) => ipcRenderer.invoke(IPC_CHANNELS.TIKTOK_CONNECT, payload),
  disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.TIKTOK_DISCONNECT),
  loginTikTok: () => ipcRenderer.invoke(IPC_CHANNELS.TIKTOK_LOGIN),
  logoutTikTok: () => ipcRenderer.invoke(IPC_CHANNELS.TIKTOK_LOGOUT),
  testEvent: (input) => ipcRenderer.invoke(IPC_CHANNELS.EVENT_TEST, input),
  copyOverlayUrl: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_COPY),
  openOverlay: () => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_OPEN),
  openOverlayStudio: (opts) => ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_OPEN_STUDIO, opts),
  copyJarUrl: () => ipcRenderer.invoke(IPC_CHANNELS.JAR_COPY),
  openJar: () => ipcRenderer.invoke(IPC_CHANNELS.JAR_OPEN),
  openJarStudio: (opts) => ipcRenderer.invoke(IPC_CHANNELS.JAR_OPEN_STUDIO, opts),
  copyJarTestUrl: () => ipcRenderer.invoke(IPC_CHANNELS.JAR_COPY_TEST),
  openJarTest: () => ipcRenderer.invoke(IPC_CHANNELS.JAR_OPEN_TEST),
  testJarGift: (sample) => ipcRenderer.invoke(IPC_CHANNELS.JAR_TEST_GIFT, sample),
  resetJar: () => ipcRenderer.invoke(IPC_CHANNELS.JAR_RESET),
  openDataFolder: () => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_DATA_FOLDER),
  setTtsDucking: (payload) => ipcRenderer.send(IPC_CHANNELS.TTS_DUCKING, payload),
  fishSetApiKey: (apiKey) => ipcRenderer.invoke(IPC_CHANNELS.TTS_FISH_SET_KEY, apiKey),
  fishTestKey: (apiKey) => ipcRenderer.invoke(IPC_CHANNELS.TTS_FISH_TEST_KEY, apiKey),
  fishListVoices: (query) => ipcRenderer.invoke(IPC_CHANNELS.TTS_FISH_LIST_VOICES, query),
  fishSynthesize: (payload) => ipcRenderer.invoke(IPC_CHANNELS.TTS_FISH_SYNTHESIZE, payload),
  fishClearCache: () => ipcRenderer.invoke(IPC_CHANNELS.TTS_FISH_CLEAR_CACHE),
  discordStatus: () => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_STATUS),
  discordConnect: () => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_CONNECT),
  discordDisconnect: () => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_DISCONNECT),
  discordTest: () => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_TEST),
  discordSetOptions: (patch) => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_SET_OPTIONS, patch),
  discordSetWebhook: (url) => ipcRenderer.invoke(IPC_CHANNELS.DISCORD_SET_WEBHOOK, url),
  onDiscordStatus: (callback) => subscribe(IPC_CHANNELS.ON_DISCORD_STATUS, callback),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD),
  installUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL),
  onUpdateStatus: (callback) => subscribe(IPC_CHANNELS.ON_UPDATE_STATUS, callback),
  onAlert: (callback) => subscribe(IPC_CHANNELS.ON_ALERT, callback),
  onIncomingEvent: (callback) => subscribe(IPC_CHANNELS.ON_INCOMING_EVENT, callback),
  onState: (callback) => subscribe(IPC_CHANNELS.ON_STATE, callback),
  onStatus: (callback) => subscribe(IPC_CHANNELS.ON_STATUS, callback)
};

contextBridge.exposeInMainWorld('tiktato', api);
