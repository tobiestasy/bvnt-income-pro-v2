'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ResEdit = require('resedit');

/**
 * Hook afterPack cho electron-builder trên Windows:
 * Nhúng trực tiếp biểu tượng BVNT (build/icon.ico) và thông tin phiên bản vào tệp .exe chính
 * bằng thư viện `resedit` thuần JavaScript (đã đi kèm electron-builder).
 * Giải pháp này tránh phải tải gói winCodeSign (chứa symlink macOS gây lỗi phân quyền 7-Zip
 * trên các máy Windows không bật Developer Mode hoặc không chạy quyền Administrator).
 */
async function patchWinExeIcon(context) {
  if (context.electronPlatformName !== 'win32') {
    return;
  }

  const appInfo = context.packager.appInfo;
  const projectDir = context.packager.projectDir;
  const exePath = path.join(context.appOutDir, `${appInfo.productFilename}.exe`);
  const icoPath = path.join(projectDir, 'build', 'icon.ico');

  if (!fs.existsSync(exePath)) {
    throw new Error(`[patch-win-exe-icon] Không tìm thấy tệp thực thi: ${exePath}`);
  }
  if (!fs.existsSync(icoPath)) {
    throw new Error(`[patch-win-exe-icon] Không tìm thấy tệp biểu tượng: ${icoPath}`);
  }

  const exeBuffer = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeBuffer);
  const res = ResEdit.NtExecutableResource.from(exe);

  // 1. Thay thế nhóm biểu tượng chính trong PE resource (RT_GROUP_ICON + RT_ICON)
  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const targetGroupId = existingGroups.length > 0 ? existingGroups[0].id : 1;
  const targetGroupLang = existingGroups.length > 0 ? existingGroups[0].lang : 1033;

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    targetGroupId,
    targetGroupLang,
    iconFile.icons.map((item) => item.data)
  );

  // 2. Cập nhật thông tin phiên bản (VersionInfo) hiển thị trên Properties / Task Manager
  const versionInfos = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (versionInfos.length > 0) {
    const vi = versionInfos[0];
    const langs = vi.getAllLanguagesForStringValues();
    const langInfo = langs.length > 0 ? langs[0] : { lang: 1033, codepage: 1200 };

    const versionParts = String(appInfo.version || '1.0.0')
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0);
    const [major = 1, minor = 0, patch = 0, build = 0] = versionParts;

    vi.setFileVersion(major, minor, patch, build, langInfo.lang);
    vi.setProductVersion(major, minor, patch, build, langInfo.lang);
    vi.setStringValues(langInfo, {
      ProductName: appInfo.productName,
      FileDescription: appInfo.description || appInfo.productName,
      CompanyName: appInfo.companyName || appInfo.productName,
      LegalCopyright: appInfo.copyright || `Copyright © 2026 ${appInfo.productName}`,
      InternalName: appInfo.productFilename,
      OriginalFilename: `${appInfo.productFilename}.exe`,
    });
    vi.outputToResourceEntries(res.entries);
  }

  // 3. Xuất lại tệp .exe (giữ nguyên toàn bộ resource hiện có, bao gồm INTEGRITY / ELECTRONASAR)
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));

  console.log(
    `  • patched Windows exe icon & metadata via resedit  executable=${path.basename(exePath)} icons=${iconFile.icons.length}`
  );
}

module.exports = patchWinExeIcon;
module.exports.default = patchWinExeIcon;
