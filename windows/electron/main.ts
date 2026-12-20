import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, safeStorage, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

const APP_SCHEME = 'app';
const APP_HOST = 'yourist';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

// Регистрируем привилегированную схему до app.whenReady(), чтобы window.location.origin
// был app://yourist (вместо Origin: null при file://) для корректной работы CORS_ORIGINS.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function registerAppProtocol(): void {
  const distDir = path.resolve(__dirname, '../dist');

  protocol.handle(APP_SCHEME, async (request) => {
    const reqUrl = new URL(request.url);
    if (reqUrl.hostname !== APP_HOST) {
      return new Response('Not Found', { status: 404 });
    }

    const decodedPath = decodeURIComponent(reqUrl.pathname || '/');
    const relPath = decodedPath.replace(/^\/+/, '') || 'index.html';
    let filePath = path.resolve(distDir, relPath);

    // Защита от path traversal за пределы dist/
    if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) {
      return new Response('Forbidden', { status: 403 });
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (!path.extname(relPath)) {
        filePath = path.join(distDir, 'index.html');
      } else {
        return new Response('Not Found', { status: 404 });
      }
    }

    try {
      const content = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      return new Response(new Uint8Array(content), {
        status: 200,
        headers: {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        },
      });
    } catch {
      return new Response('Internal Server Error', { status: 500 });
    }
  });
}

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
    void win.loadURL(`${APP_ORIGIN}/index.html`);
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
    origin: APP_ORIGIN,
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
  registerAppProtocol();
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
