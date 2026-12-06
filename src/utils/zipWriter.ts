/**
 * Bộ tạo tệp nén ZIP chuẩn PKZIP (phương thức Stored = 0, hỗ trợ tên tệp UTF-8)
 * bằng TypeScript thuần — không phụ thuộc thư viện ngoài, tương thích tuyệt đối với
 * Windows Explorer, macOS, 7-Zip, Zalo và Node/Vitest.
 */

export interface ZipInputEntry {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function deduplicateEntryName(rawName: string, usedNames: Set<string>): string {
  const clean = rawName.replace(/^[\\/]+/, '').trim() || 'file.bin';
  if (!usedNames.has(clean)) {
    usedNames.add(clean);
    return clean;
  }
  const dotIdx = clean.lastIndexOf('.');
  const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
  let counter = 2;
  let candidate = `${stem}_${counter}${ext}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${stem}_${counter}${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

/**
 * Đóng gói mảng `{ name, data }` thành tệp ZIP nhị phân (`Uint8Array`) hoàn chỉnh
 * với cờ UTF-8 (`0x0800`), phương thức Stored (`0`) tối ưu cho ảnh PNG và CRC-32 chuẩn IEEE 802.3.
 */
export function createStoredZipBytes(entries: ZipInputEntry[], now = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const { dosTime, dosDate } = toDosDateTime(now);

  interface PreparedEntry {
    nameBytes: Uint8Array;
    data: Uint8Array;
    crc: number;
    localHeaderOffset: number;
  }

  const prepared: PreparedEntry[] = [];
  let localTotalSize = 0;
  let cdTotalSize = 0;

  for (const entry of entries) {
    const safeName = deduplicateEntryName(entry.name, usedNames);
    const nameBytes = encoder.encode(safeName);
    const data = entry.data;
    const crc = computeCrc32(data);

    prepared.push({
      nameBytes,
      data,
      crc,
      localHeaderOffset: localTotalSize,
    });

    localTotalSize += 30 + nameBytes.length + data.length;
    cdTotalSize += 46 + nameBytes.length;
  }

  const eocdSize = 22;
  const out = new Uint8Array(localTotalSize + cdTotalSize + eocdSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  // 1. Ghi từng Local File Header + Dữ liệu gốc
  let offset = 0;
  for (const item of prepared) {
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed (2.0)
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // Compression method: Stored (0)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc >>> 0, true);
    view.setUint32(offset + 18, item.data.length >>> 0, true);
    view.setUint32(offset + 22, item.data.length >>> 0, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // Extra length

    out.set(item.nameBytes, offset + 30);
    out.set(item.data, offset + 30 + item.nameBytes.length);
    offset += 30 + item.nameBytes.length + item.data.length;
  }

  // 2. Ghi Central Directory Headers
  const cdOffset = offset;
  for (const item of prepared) {
    view.setUint32(offset, 0x02014b50, true); // Central directory signature
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 10, 0, true); // Stored (0)
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc >>> 0, true);
    view.setUint32(offset + 20, item.data.length >>> 0, true);
    view.setUint32(offset + 24, item.data.length >>> 0, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // Extra length
    view.setUint16(offset + 32, 0, true); // Comment length
    view.setUint16(offset + 34, 0, true); // Disk number start
    view.setUint16(offset + 36, 0, true); // Internal attrs
    view.setUint32(offset + 38, 0, true); // External attrs
    view.setUint32(offset + 42, item.localHeaderOffset >>> 0, true);

    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }

  // 3. Ghi End of Central Directory (EOCD)
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, cdTotalSize >>> 0, true);
  view.setUint32(offset + 16, cdOffset >>> 0, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}
