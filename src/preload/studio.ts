import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type TiktatoStudioApi } from '../shared/ipc';

const studioApi: TiktatoStudioApi = {
  close: () => ipcRenderer.send(IPC_CHANNELS.STUDIO_CLOSE)
};

contextBridge.exposeInMainWorld('tiktatoStudio', studioApi);
