import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

const TOKEN_FILE = () => path.join(app.getPath('userData'), 'session.bin');

let ramTokensFallback: string | null = null;

function saveEncryptedTokens(rawJson: string | null): boolean {
  if (!rawJson) {
    ramTokensFallback = null;
    try {
      const f = TOKEN_FILE();
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
    return true;
  }

  // На Windows safeStorage использует системный DPAPI для шифрования токенов
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const encrypted = safeStorage.encryptString(rawJson);
      fs.writeFileSync(TOKEN_FILE(), encrypted);
      ramTokensFallback = null;
      return true;
    } catch {
      ramTokensFallback = rawJson;
      return false;
    }
  }

  ramTokensFallback = rawJson;
  return false;
}

function loadEncryptedTokens(): string | null {
  if (safeStorage.isEncryptionAvailable()) {
    try {
      const f = TOKEN_FILE();
      if (!fs.existsSync(f)) return ramTokensFallback;
      const buf = fs.readFileSync(f);
      return safeStorage.decryptString(buf);
    } catch {
      return ramTokensFallback;
    }
  }
  return ramTokensFallback;
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    title: 'Yourist — Правовой ИИ-ассистент',
    backgroundColor: '#F7F6F2',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.YOURIST_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  return win;
}

ipcMain.handle('tokens:save', (_event, rawJson: string | null) => {
  return saveEncryptedTokens(rawJson);
});

ipcMain.handle('tokens:load', () => {
  return loadEncryptedTokens();
});

ipcMain.handle('app:info', () => {
  return {
    platform: process.platform,
    version: app.getVersion(),
    dpapiAvailable: safeStorage.isEncryptionAvailable(),
  };
});

ipcMain.handle('file:saveJson', async (_event, defaultName: string, content: string) => {
  const res = await dialog.showSaveDialog({
    title: 'Сохранить обезличенную телеметрию',
    defaultPath: defaultName,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, content, 'utf-8');
  return true;
});

ipcMain.handle('shell:openExternal', async (_event, url: string) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
    await shell.openExternal(url);
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
