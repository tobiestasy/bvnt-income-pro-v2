/**
 * Bộ tạo biểu tượng nhị phân chuẩn Windows (.ico) và PNG (.png) cho BVNT Income Pro 2026.
 * Viết bằng Node.js thuần 100% (chỉ dùng node:fs, node:path, node:zlib, node:url), không cần thư viện ngoài.
 *
 * Đầu ra:
 * - build/icon.png (PNG RGBA 256x256 chuẩn đầy đủ PNG signature, IHDR, IDAT zlib, IEND + CRC32 IEEE 802.3)
 * - build/icon.ico (Windows ICO đa kích thước 256, 64, 48, 32, 16 dạng PNG-in-ICO chuẩn Vista/Win10/Win11)
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const BUILD_DIR = path.join(PROJECT_ROOT, 'build');
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ICO_SIZES = [256, 64, 48, 32, 16];

// Bảng tra CRC32 chuẩn IEEE 802.3 (đa thức phản xạ 0xEDB88320)
const CRC32_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[n] = c >>> 0;
}

/**
 * Tính mã kiểm tra CRC32 (IEEE 802.3) cho bộ đệm đầu vào.
 */
function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Đóng gói 1 chunk PNG hợp lệ: [4B length][4B ASCII type][data][4B CRC32(type + data)].
 */
function createPngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  if (typeBuf.length !== 4) {
    throw new Error(`Loại chunk PNG không hợp lệ: ${type}`);
  }

  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

/**
 * Mã hóa mảng pixel RGBA (non-premultiplied, 4 byte/pixel) thành tệp PNG chuẩn.
 */
function encodePngRgba(width, height, rgbaPixels) {
  const expectedLength = width * height * 4;
  if (rgbaPixels.length !== expectedLength) {
    throw new Error(`Kích thước bộ đệm RGBA không khớp (${rgbaPixels.length} !== ${expectedLength}).`);
  }

  // IHDR (13 byte): width(4), height(4), bitDepth=8(1), colorType=6 RGBA(1), compression=0, filter=0, interlace=0
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // Bit depth = 8 bit/kênh
  ihdrData[9] = 6; // Color type = 6 (Truecolor + Alpha / RGBA)
  ihdrData[10] = 0; // Compression method = 0 (Deflate)
  ihdrData[11] = 0; // Filter method = 0 (Adaptive)
  ihdrData[12] = 0; // Interlace method = 0 (None)

  // Tạo dữ liệu scanline thô: mỗi dòng gồm 1 byte filter (0 = None) + width * 4 byte RGBA
  const rowStride = width * 4;
  const rawScanlines = Buffer.alloc((rowStride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const destRowStart = y * (rowStride + 1);
    const srcRowStart = y * rowStride;
    rawScanlines[destRowStart] = 0; // Filter type 0 (None)
    rgbaPixels.copy(rawScanlines, destRowStart + 1, srcRowStart, srcRowStart + rowStride);
  }

  const compressedIdat = zlib.deflateSync(rawScanlines, { level: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    createPngChunk('IHDR', ihdrData),
    createPngChunk('IDAT', compressedIdat),
    createPngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Đóng gói danh sách ảnh PNG thành tệp Windows ICO chuẩn (PNG-in-ICO, Vista/Win10/Win11).
 * @param {Array<{ size: number; png: Buffer }>} entries
 */
function encodeIcoFromPngs(entries) {
  const count = entries.length;
  // ICONDIR header (6 byte): reserved=0(2B), type=1 ICO(2B), count(2B)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  const imageBuffers = [];
  let currentOffset = 6 + count * 16;

  for (const entry of entries) {
    const { size, png } = entry;
    // ICONDIRENTRY (16 byte)
    const dir = Buffer.alloc(16);
    // Quy chuẩn Windows ICO: kích thước 256px BẮT BUỘC ghi byte 0
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0; // bColorCount = 0 (truecolor >= 8bpp)
    dir[3] = 0; // bReserved = 0
    dir.writeUInt16LE(1, 4); // wPlanes = 1
    dir.writeUInt16LE(32, 6); // wBitCount = 32 (RGBA)
    dir.writeUInt32LE(png.length, 8); // dwBytesInRes
    dir.writeUInt32LE(currentOffset, 12); // dwImageOffset

    dirEntries.push(dir);
    imageBuffers.push(png);
    currentOffset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...imageBuffers]);
}

// --- Hình học SDF & Kết xuất biểu tượng nhận diện Bảo Việt Nhân Thọ (BVNT) ---

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Khoảng cách có dấu (SDF) tới hình chữ nhật bo góc tâm (0, 0), bán trục (bx, by), bán kính góc r.
 */
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Đa giác lồi hình khiên Bảo Việt (10 đỉnh theo chiều kim đồng hồ trong hệ tọa độ Y hướng xuống).
 */
const SHIELD_VERTICES = [
  [0.0, -0.57],
  [0.47, -0.48],
  [0.47, -0.02],
  [0.37, 0.27],
  [0.19, 0.48],
  [0.0, 0.60],
  [-0.19, 0.48],
  [-0.37, 0.27],
  [-0.47, -0.02],
  [-0.47, -0.48],
];

/**
 * Khoảng cách có dấu (SDF) tới đa giác lồi hình khiên (có bo mềm góc theo bán kính cornerRadius).
 */
function sdShield(px, py, cornerRadius) {
  let minDistSq = Infinity;
  let inside = true;
  const n = SHIELD_VERTICES.length;

  for (let i = 0; i < n; i += 1) {
    const a = SHIELD_VERTICES[i];
    const b = SHIELD_VERTICES[(i + 1) % n];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const wx = px - a[0];
    const wy = py - a[1];

    // Kiểm tra phía trong đa giác lồi chiều kim đồng hồ (Y hướng xuống)
    if (ex * wy - ey * wx < 0) {
      inside = false;
    }

    const lenSq = ex * ex + ey * ey;
    const t = clamp((wx * ex + wy * ey) / lenSq, 0, 1);
    const dx = wx - ex * t;
    const dy = wy - ey * t;
    const dSq = dx * dx + dy * dy;
    if (dSq < minDistSq) {
      minDistSq = dSq;
    }
  }

  const dist = Math.sqrt(minDistSq);
  return (inside ? -dist : dist) - cornerRadius;
}

// Bộ đệm mẫu tái sử dụng để tránh cấp phát bộ nhớ trong vòng lặp SSAA
const sampleOut = [0, 0, 0, 0];

/**
 * Tính màu RGBA [0..255, 0..255, 0..255, 0..1] tại tọa độ chuẩn hóa (x, y) ∈ [-1, 1]^2.
 * Bảng màu nhận diện BVNT:
 * - Nền bo góc Xanh Navy: #003B73 (0, 59, 115) -> #002850 (0, 40, 80)
 * - Điểm nhấn Xanh Dương: #0072CE (0, 114, 206)
 * - Viền & Huy hiệu Khiên / Chữ thập Vàng Gold: #D4AF37 (212, 175, 55) kèm ánh kim #F4DA7E
 */
function evaluateIconSample(x, y, aaWidth) {
  // 1. Nền hình vuông bo góc (lề ngoài ~8% cạnh, bo góc ~22%)
  const dOuter = sdRoundedBox(x, y, 0.92, 0.92, 0.28);
  const bgAlpha = 1 - smoothstep(-aaWidth, aaWidth, dOuter);

  if (bgAlpha <= 0.0001) {
    sampleOut[0] = 0;
    sampleOut[1] = 0;
    sampleOut[2] = 0;
    sampleOut[3] = 0;
    return;
  }

  // Gradient chéo Xanh Navy #003B73 -> #002850
  const diagT = clamp((x + y + 1.84) / 3.68, 0, 1);
  let r = lerp(0, 0, diagT);
  let g = lerp(59, 40, diagT);
  let b = lerp(115, 80, diagT);

  // Vầng sáng điểm nhấn Xanh Dương #0072CE phía trên
  const glowDistSq = x * x + (y + 0.56) * (y + 0.56);
  const glowFactor = Math.exp(-glowDistSq * 2.1) * 0.46;
  r = lerp(r, 0, glowFactor);
  g = lerp(g, 114, glowFactor);
  b = lerp(b, 206, glowFactor);

  // Ánh sáng vòng cung tinh tế phía dưới tăng độ nổi khối
  const lowerGlow = Math.exp(-((x - 0.35) * (x - 0.35) + (y - 0.65) * (y - 0.65)) * 2.8) * 0.16;
  r = lerp(r, 0, lowerGlow);
  g = lerp(g, 114, lowerGlow);
  b = lerp(b, 206, lowerGlow);

  // Dải ánh kim vàng Gold dùng chung cho viền & huy hiệu (#F4DA7E -> #D4AF37 -> #B08A1F)
  const goldT = clamp((x * 0.55 + y * 0.85 + 1.1) / 2.2, 0, 1);
  let goldR;
  let goldG;
  let goldB;
  if (goldT < 0.5) {
    const k = goldT * 2;
    goldR = lerp(244, 212, k);
    goldG = lerp(218, 175, k);
    goldB = lerp(126, 55, k);
  } else {
    const k = (goldT - 0.5) * 2;
    goldR = lerp(212, 176, k);
    goldG = lerp(175, 138, k);
    goldB = lerp(55, 31, k);
  }

  // 2. Viền khung vàng Gold nội tiếp sắc nét
  const dFrame = Math.abs(dOuter + 0.068) - 0.022;
  const frameMask = 1 - smoothstep(-aaWidth, aaWidth, dFrame);
  if (frameMask > 0) {
    r = lerp(r, goldR, frameMask * 0.92);
    g = lerp(g, goldG, frameMask * 0.92);
    b = lerp(b, goldB, frameMask * 0.92);
  }

  // 3. Huy hiệu hình Khiên Bảo Việt (nền Xanh Dương #0072CE hai sắc độ + viền vàng Gold #D4AF37)
  const dShieldOuter = sdShield(x, y, 0.035);

  // Bóng đổ mềm nhẹ phía sau khiên
  const dShieldShadow = sdShield(x, y - 0.045, 0.045);
  const shadowMask = (1 - smoothstep(-0.02, 0.09, dShieldShadow)) * 0.35;
  if (shadowMask > 0) {
    r *= 1 - shadowMask;
    g *= 1 - shadowMask;
    b *= 1 - shadowMask;
  }

  const shieldMask = 1 - smoothstep(-aaWidth, aaWidth, dShieldOuter);
  if (shieldMask > 0) {
    // Nội thất bên trong khiên: Xanh Dương #0072CE -> #004687, tách sáng trái/phải kiểu huy hiệu
    const shieldGradY = clamp((y + 0.6) / 1.24, 0, 1);
    const isRightHalf = smoothstep(-aaWidth, aaWidth, x);

    const leftR = lerp(0, 0, shieldGradY);
    const leftG = lerp(114, 68, shieldGradY);
    const leftB = lerp(206, 136, shieldGradY);

    const rightR = lerp(10, 0, shieldGradY);
    const rightG = lerp(136, 86, shieldGradY);
    const rightB = lerp(226, 162, shieldGradY);

    let sr = lerp(leftR, rightR, isRightHalf);
    let sg = lerp(leftG, rightG, isRightHalf);
    let sb = lerp(leftB, rightB, isRightHalf);

    // Đường viền vàng Gold dày của khiên
    const dShieldInner = dShieldOuter + 0.072;
    const shieldRimMask = smoothstep(-aaWidth, aaWidth, dShieldInner);
    sr = lerp(sr, goldR, shieldRimMask);
    sg = lerp(sg, goldG, shieldRimMask);
    sb = lerp(sb, goldB, shieldRimMask);

    // 4. Chữ thập vàng Gold biểu tượng bảo vệ & thịnh vượng ngay trung tâm khiên
    const dCrossV = sdRoundedBox(x, y + 0.01, 0.088, 0.31, 0.032);
    const dCrossH = sdRoundedBox(x, y + 0.06, 0.275, 0.088, 0.032);
    const dCross = Math.min(dCrossV, dCrossH);
    const crossMask = 1 - smoothstep(-aaWidth, aaWidth, dCross);

    if (crossMask > 0) {
      // Sáng ánh kim rực rỡ trên thân chữ thập để cực rõ ngay cả ở 16x16
      const crossLight = clamp((0.35 - y) * 0.55, 0, 1);
      let cr = lerp(212, 250, crossLight);
      let cg = lerp(175, 228, crossLight);
      let cb = lerp(55, 146, crossLight);

      // Tâm kim cương sáng tạo điểm nhấn tinh xảo tại giao điểm chữ thập
      const dDiamond = Math.abs(x) + Math.abs(y + 0.06) - 0.072;
      const diamondMask = 1 - smoothstep(-aaWidth, aaWidth, dDiamond);
      if (diamondMask > 0) {
        cr = lerp(cr, 255, diamondMask * 0.72);
        cg = lerp(cg, 248, diamondMask * 0.72);
        cb = lerp(cb, 218, diamondMask * 0.72);
      }

      sr = lerp(sr, cr, crossMask);
      sg = lerp(sg, cg, crossMask);
      sb = lerp(sb, cb, crossMask);
    }

    r = lerp(r, sr, shieldMask);
    g = lerp(g, sg, shieldMask);
    b = lerp(b, sb, shieldMask);
  }

  sampleOut[0] = r;
  sampleOut[1] = g;
  sampleOut[2] = b;
  sampleOut[3] = bgAlpha;
}

/**
 * Kết xuất biểu tượng thành mảng pixel RGBA kích thước size x size với khử răng cưa 4x4 SSAA.
 */
function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 Super-Sampling Anti-Aliasing (16 mẫu/pixel)
  const invTotalSamples = 1 / (ss * ss);
  const aaWidth = 1.15 / size;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < ss; sy += 1) {
        const ny = ((py + (sy + 0.5) / ss) / size) * 2 - 1;
        for (let sx = 0; sx < ss; sx += 1) {
          const nx = ((px + (sx + 0.5) / ss) / size) * 2 - 1;
          evaluateIconSample(nx, ny, aaWidth);
          const a = sampleOut[3];
          sumR += sampleOut[0] * a;
          sumG += sampleOut[1] * a;
          sumB += sampleOut[2] * a;
          sumA += a;
        }
      }

      const idx = (py * size + px) * 4;
      const avgA = sumA * invTotalSamples;

      // Chuyển ngược về Straight Alpha (non-premultiplied) theo đúng đặc tả PNG
      if (avgA > 1e-6) {
        rgba[idx] = Math.round(clamp(sumR / sumA, 0, 255));
        rgba[idx + 1] = Math.round(clamp(sumG / sumA, 0, 255));
        rgba[idx + 2] = Math.round(clamp(sumB / sumA, 0, 255));
        rgba[idx + 3] = Math.round(clamp(avgA * 255, 0, 255));
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return rgba;
}

/**
 * Tự kiểm tra tính hợp lệ cấu trúc nhị phân PNG và ICO sau khi sinh.
 */
function verifyOutputs(png256, icoBuffer, entries) {
  if (!png256.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('Kiểm tra thất bại: Chữ ký PNG không hợp lệ.');
  }
  const ihdrWidth = png256.readUInt32BE(16);
  const ihdrHeight = png256.readUInt32BE(20);
  if (ihdrWidth !== 256 || ihdrHeight !== 256) {
    throw new Error(`Kiểm tra thất bại: Kích thước IHDR không khớp (${ihdrWidth}x${ihdrHeight}).`);
  }

  const icoType = icoBuffer.readUInt16LE(2);
  const icoCount = icoBuffer.readUInt16LE(4);
  if (icoType !== 1 || icoCount !== entries.length) {
    throw new Error(`Kiểm tra thất bại: Header ICO không hợp lệ (type=${icoType}, count=${icoCount}).`);
  }
  if (icoBuffer[6] !== 0 || icoBuffer[7] !== 0) {
    throw new Error('Kiểm tra thất bại: Mục 256x256 trong ICO phải ghi byte kích thước bằng 0.');
  }
}

function main() {
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });

  const entries = ICO_SIZES.map((size) => {
    const rgba = renderIconRgba(size);
    const png = encodePngRgba(size, size, rgba);
    return { size, png };
  });

  const png256 = entries[0].png;
  const icoBuffer = encodeIcoFromPngs(entries);

  verifyOutputs(png256, icoBuffer, entries);

  const pngPath = path.join(BUILD_DIR, 'icon.png');
  const icoPath = path.join(BUILD_DIR, 'icon.ico');

  fs.writeFileSync(pngPath, png256);
  fs.writeFileSync(icoPath, icoBuffer);

  // Sinh thêm bộ biểu tượng chuẩn PWA / Apple Touch Icon cho iPad & Mobile vào public/
  const pwaSizes = [
    { name: 'apple-touch-icon.png', size: 180 },
    { name: 'icon-192.png', size: 192 },
    { name: 'icon-512.png', size: 512 },
    { name: 'icon.png', size: 256 },
  ];

  for (const { name, size } of pwaSizes) {
    const rgba = renderIconRgba(size);
    const pngBuf = encodePngRgba(size, size, rgba);
    fs.writeFileSync(path.join(PUBLIC_DIR, name), pngBuf);
  }

  console.log('[BVNT Icon] Đã tạo thành công bộ biểu tượng nhị phân:');
  console.log(`  • PNG 256x256 : ${pngPath} (${png256.length.toLocaleString('en-US')} bytes)`);
  console.log(
    `  • Windows ICO : ${icoPath} (${icoBuffer.length.toLocaleString('en-US')} bytes, ${ICO_SIZES.join('/')}px)`,
  );
  console.log('  • PWA & Apple Icons (public/): apple-touch-icon.png (180px), icon-192.png, icon-512.png, icon.png');
}

main();
