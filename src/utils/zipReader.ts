/**
 * Bộ giải nén ZIP / Deflate-raw thuần phía client (không phụ thuộc thư viện ngoài),
 * dùng chung cho trích xuất nội dung OpenXML từ tệp PowerPoint (.pptx) và Word (.docx).
 * Tương thích hoàn toàn với trình duyệt hiện đại, Electron và Node.js 20+.
 */

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (compressed.byteLength === 0) {
    return new Uint8Array(0);
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Môi trường hiện tại không hỗ trợ DecompressionStream để giải nén tệp OpenXML (.docx/.pptx).'
    );
  }
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  const ds = new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<
    Uint8Array,
    Uint8Array
  >;
  const stream = new Blob([safeCopy]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Đọc và giải nén các tệp văn bản UTF-8 khớp điều kiện `entryPredicate` bên trong vùng nhớ ZIP.
 * Hỗ trợ cả phương thức lưu trữ Stored (0) và nén Deflate (8).
 */
export async function readZipTextEntries(
  buffer: ArrayBuffer,
  entryPredicate: (name: string) => boolean
): Promise<Array<{ name: string; text: string }>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  if (bytes.length < 22) {
    throw new Error('Tệp không đúng định dạng ZIP OpenXML hợp lệ (kích thước quá nhỏ).');
  }

  // Tìm chữ ký End of Central Directory (0x06054b50) từ cuối file ZIP (tối đa 65.557 byte)
  const minEocdPos = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdPos; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Tệp không đúng định dạng ZIP OpenXML hợp lệ (không tìm thấy EOCD).');
  }

  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdEnd = Math.min(bytes.length, cdOffset + cdSize);

  const results: Array<{ name: string; text: string }> = [];
  let ptr = cdOffset;

  while (ptr + 46 <= cdEnd) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;

    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const entryName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!entryPredicate(entryName)) continue;

    if (localHeaderOffset + 30 > bytes.length) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = Math.min(bytes.length, dataStart + compSize);
    const rawSlice = bytes.subarray(dataStart, dataEnd);

    let unpackedBytes: Uint8Array;
    if (method === 0) {
      unpackedBytes = rawSlice;
    } else if (method === 8) {
      unpackedBytes = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }

    results.push({
      name: entryName,
      text: decoder.decode(unpackedBytes),
    });
  }

  return results;
}
