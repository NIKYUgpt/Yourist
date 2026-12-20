import { contextBridge, ipcRenderer } from 'electron';

export interface YouristDesktopBridge {
  saveTokens: (rawJson: string | null) => Promise<boolean>;
  loadTokens: () => Promise<string | null>;
  getAppInfo: () => Promise<{ platform: string; version: string; dpapiAvailable: boolean }>;
  saveJsonFile: (defaultName: string, content: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<void>;
}

const bridge: YouristDesktopBridge = {
  saveTokens: (rawJson) => ipcRenderer.invoke('tokens:save', rawJson),
  loadTokens: () => ipcRenderer.invoke('tokens:load'),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  saveJsonFile: (defaultName, content) => ipcRenderer.invoke('file:saveJson', defaultName, content),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
};

contextBridge.exposeInMainWorld('youristDesktop', bridge);
