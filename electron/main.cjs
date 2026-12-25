'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell, screen, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_TITLE = 'BVNT Income Pro V2 — Dự báo Doanh số & Thu nhập';
const APP_USER_MODEL_ID = 'vn.bvnt.incomeprov2';
const DEFAULT_WIDTH = 1366;
const DEFAULT_HEIGHT = 840;
const MIN_WIDTH = 1080;
const MIN_HEIGHT = 700;
const BACKGROUND_COLOR = '#EEF4FB';
const WINDOW_STATE_FILENAME = 'window-state.json';

/** @type {BrowserWindow | null} */
let mainWindow = null;

function resolveWindowIcon() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
  ];

  if (process.resourcesPath) {
    candidates.push(
      path.join(process.resourcesPath, 'build', 'icon.ico'),
      path.join(process.resourcesPath, 'icon.ico'),
      path.join(process.resourcesPath, 'build', 'icon.png'),
      path.join(process.resourcesPath, 'icon.png'),
    );
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Bỏ qua nếu không thể kiểm tra đường dẫn
    }
  }
  return undefined;
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), WINDOW_STATE_FILENAME);
}

function isWindowBoundsVisible(x, y, width, height) {
  const displays = screen.getAllDisplays();
  if (!displays || displays.length === 0) {
    return false;
  }

  const minVisibleWidth = 100;
  const minVisibleHeight = 60;

  return displays.some((display) => {
    const area = display.workArea;
    const overlapX = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const overlapY = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
    return overlapX >= minVisibleWidth && overlapY >= minVisibleHeight;
  });
}

function loadWindowState() {
  const fallback = {
    width: DEFAULT_WIDTH,
    height: DEFAULT_HEIGHT,
    x: undefined,
    y: undefined,
    isMaximized: false,
  };

  try {
    const statePath = getWindowStatePath();
    if (!fs.existsSync(statePath)) {
      return fallback;
    }

    const raw = fs.readFileSync(statePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return fallback;
    }

    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? Math.max(MIN_WIDTH, Math.round(parsed.width))
        : DEFAULT_WIDTH;
    const height =
      typeof parsed.height === 'number' && Number.isFinite(parsed.height)
        ? Math.max(MIN_HEIGHT, Math.round(parsed.height))
        : DEFAULT_HEIGHT;

    let x;
    let y;
    if (
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      const candidateX = Math.round(parsed.x);
      const candidateY = Math.round(parsed.y);
      if (isWindowBoundsVisible(candidateX, candidateY, width, height)) {
        x = candidateX;
        y = candidateY;
      }
    }

    return {
      width,
      height,
      x,
      y,
      isMaximized: Boolean(parsed.isMaximized),
    };
  } catch {
    return fallback;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) {
    return;
  }

  try {
    const isMaximized = win.isMaximized();
    const bounds = win.getNormalBounds();
    const payload = {
      x: bounds.x,
      y: bounds.y,
      width: Math.max(MIN_WIDTH, bounds.width),
      height: Math.max(MIN_HEIGHT, bounds.height),
      isMaximized,
    };

    const statePath = getWindowStatePath();
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    fs.writeFileSync(statePath, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Bỏ qua lỗi ghi file
  }
}

function sanitizePdfFileName(suggestedFileName) {
  const defaultName = 'BVNT-Income-Pro-V2-Phieu-Thu-Nhap.pdf';
  if (typeof suggestedFileName !== 'string' || !suggestedFileName.trim()) {
    return defaultName;
  }

  let cleaned = suggestedFileName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim();

  if (!cleaned) {
    return defaultName;
  }

  if (!/\.pdf$/i.test(cleaned)) {
    cleaned += '.pdf';
  }

  return cleaned;
}

function resolveDefaultDocumentsDir() {
  for (const key of ['documents', 'downloads', 'home']) {
    try {
      const dir = app.getPath(key);
      if (dir) {
        return dir;
      }
    } catch {
      // Thử thư mục kế tiếp
    }
  }
  return process.cwd();
}

async function exportWindowToPdf(targetWindow, suggestedFileName) {
  if (!targetWindow || targetWindow.isDestroyed()) {
    return {
      saved: false,
      error: 'Không tìm thấy cửa sổ ứng dụng đang hoạt động.',
    };
  }

  try {
    const safeFileName = sanitizePdfFileName(suggestedFileName);
    const defaultPath = path.join(resolveDefaultDocumentsDir(), safeFileName);

    const dialogResult = await dialog.showSaveDialog(targetWindow, {
      title: 'Lưu Phiếu Thu Nhập / Báo cáo (PDF)',
      defaultPath,
      buttonLabel: 'Lưu PDF',
      filters: [{ name: 'Tài liệu PDF (*.pdf)', extensions: ['pdf'] }],
    });

    if (dialogResult.canceled || !dialogResult.filePath) {
      return { saved: false, canceled: true };
    }

    const pdfBuffer = await targetWindow.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      pageSize: 'A4',
    });

    await fs.promises.writeFile(dialogResult.filePath, pdfBuffer);
    return { saved: true, filePath: dialogResult.filePath };
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function configureDownloadHandler() {
  session.defaultSession.on('will-download', (_event, item) => {
    const filename = item.getFilename() || 'bvnt-export';
    const ext = path.extname(filename).toLowerCase();

    /** @type {Array<{ name: string; extensions: string[] }>} */
    const filters = [];
    if (ext === '.xlsx') {
      filters.push({ name: 'Bảng tính Excel (*.xlsx)', extensions: ['xlsx'] });
    } else if (ext === '.png') {
      filters.push({ name: 'Hình ảnh PNG (*.png)', extensions: ['png'] });
    } else if (ext === '.json') {
      filters.push({ name: 'Dữ liệu sao lưu JSON (*.json)', extensions: ['json'] });
    } else if (ext === '.zip') {
      filters.push({ name: 'Tệp nén ZIP (*.zip)', extensions: ['zip'] });
    } else if (ext === '.pdf') {
      filters.push({ name: 'Tài liệu PDF (*.pdf)', extensions: ['pdf'] });
    }
    filters.push({ name: 'Tất cả tệp (*.*)', extensions: ['*'] });

    let downloadsDir = resolveDefaultDocumentsDir();
    try {
      downloadsDir = app.getPath('downloads') || downloadsDir;
    } catch {
      // Giữ nguyên thư mục dự phòng
    }

    item.setSaveDialogOptions({
      title: 'Lưu tệp xuất dữ liệu',
      defaultPath: path.join(downloadsDir, filename),
      buttonLabel: 'Lưu tệp',
      filters,
    });
  });
}

function configureMediaPermissions() {
  const allowedPermissions = new Set(['media', 'audioCapture', 'microphone']);
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });
}

function createMainWindow() {
  const savedState = loadWindowState();
  const iconPath = resolveWindowIcon();
  const appVersion = app.getVersion() || '2.0.0';

  /** @type {import('electron').BrowserWindowConstructorOptions} */
  const windowOptions = {
    width: savedState.width,
    height: savedState.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    backgroundColor: BACKGROUND_COLOR,
    title: APP_TITLE,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      additionalArguments: [`--bvnt-version=${appVersion}`],
    },
  };

  if (typeof savedState.x === 'number' && typeof savedState.y === 'number') {
    windowOptions.x = savedState.x;
    windowOptions.y = savedState.y;
  }

  if (iconPath) {
    windowOptions.icon = iconPath;
  }

  const win = new BrowserWindow(windowOptions);
  mainWindow = win;

  // Ẩn hoàn toàn thanh menu mặc định thừa của Electron
  win.setMenuBarVisibility(false);
  win.removeMenu();

  // Phím tắt tiện ích: Ctrl+P để xuất PDF, F12 mở DevTools khi cần kiểm tra
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.control || input.meta) && input.key.toLowerCase() === 'p') {
      event.preventDefault();
      void exportWindowToPdf(win);
    } else if (input.key === 'F12') {
      win.webContents.toggleDevTools();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(url);
      }
    } catch {
      // Bỏ qua URL không hợp lệ
    }
    return { action: 'deny' };
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  let allowedDevOrigin = null;
  if (devServerUrl) {
    try {
      allowedDevOrigin = new URL(devServerUrl).origin;
    } catch {
      allowedDevOrigin = null;
    }
  }

  win.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'file:' || parsed.protocol === 'blob:' || parsed.protocol === 'data:') {
        return;
      }
      if (allowedDevOrigin && parsed.origin === allowedDevOrigin) {
        return;
      }
      event.preventDefault();
      if (parsed.protocol === 'https:') {
        void shell.openExternal(targetUrl);
      }
    } catch {
      event.preventDefault();
    }
  });

  let saveStateTimer = null;
  const scheduleSaveWindowState = () => {
    if (saveStateTimer) {
      clearTimeout(saveStateTimer);
    }
    saveStateTimer = setTimeout(() => {
      saveStateTimer = null;
      saveWindowState(win);
    }, 250);
  };

  win.on('resize', scheduleSaveWindowState);
  win.on('move', scheduleSaveWindowState);
  win.on('maximize', scheduleSaveWindowState);
  win.on('unmaximize', scheduleSaveWindowState);

  win.on('close', () => {
    if (saveStateTimer) {
      clearTimeout(saveStateTimer);
      saveStateTimer = null;
    }
    saveWindowState(win);
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.once('ready-to-show', () => {
    if (savedState.isMaximized) {
      win.maximize();
    }
    win.show();
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    if (!win.isDestroyed() && !win.isVisible()) {
      win.show();
    }
    console.error(`[BVNT Desktop V2] Lỗi tải giao diện (${errorCode}): ${errorDescription}`);
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    const indexHtmlPath = path.join(__dirname, '..', 'dist', 'index.html');
    void win.loadFile(indexHtmlPath);
  }

  return win;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      if (!mainWindow.isVisible()) {
        mainWindow.show();
      }
      mainWindow.focus();
    }
  });

  ipcMain.handle('bvnt:save-pdf', async (event, suggestedFileName) => {
    const senderWindow = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    return exportWindowToPdf(senderWindow, suggestedFileName);
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_USER_MODEL_ID);
    }

    configureDownloadHandler();
    configureMediaPermissions();
    Menu.setApplicationMenu(null);
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
