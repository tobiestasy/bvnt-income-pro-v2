/**
 * Khai báo kiểu TypeScript cho cầu nối Electron Desktop (window.bvntDesktop).
 * Tương thích strict: true; thuộc tính trên Window ở dạng optional để hỗ trợ cả bản Web/Offline HTML.
 */
export interface BvntDesktopAPI {
  isElectron: boolean;
  platform: string;
  appVersion: string;
  savePdf: (suggestedFileName?: string) => Promise<{
    saved: boolean;
    canceled?: boolean;
    filePath?: string;
    error?: string;
  }>;
}

declare global {
  interface Window {
    bvntDesktop?: BvntDesktopAPI;
  }
}
