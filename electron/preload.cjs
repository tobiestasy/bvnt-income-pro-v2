'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * Đọc phiên bản ứng dụng được truyền an toàn từ main.cjs qua additionalArguments
 * ('--bvnt-version=x.y.z') để tương thích hoàn toàn chế độ sandbox: true (không require fs/path).
 */
function resolveAppVersion() {
  const prefix = '--bvnt-version=';

  if (Array.isArray(process.argv)) {
    const match = process.argv.find(
      (arg) => typeof arg === 'string' && arg.startsWith(prefix),
    );
    if (match) {
      const value = match.slice(prefix.length).trim();
      if (value) {
        return value;
      }
    }
  }

  if (
    process.env &&
    typeof process.env.npm_package_version === 'string' &&
    process.env.npm_package_version.trim()
  ) {
    return process.env.npm_package_version.trim();
  }

  return '1.0.0';
}

const bvntDesktopApi = Object.freeze({
  isElectron: true,
  platform: typeof process.platform === 'string' ? process.platform : 'win32',
  appVersion: resolveAppVersion(),
  savePdf: (suggestedFileName) => {
    const safeName = typeof suggestedFileName === 'string' ? suggestedFileName : undefined;
    return ipcRenderer.invoke('bvnt:save-pdf', safeName);
  },
});

contextBridge.exposeInMainWorld('bvntDesktop', bvntDesktopApi);
