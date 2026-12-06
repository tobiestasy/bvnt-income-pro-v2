import { formatVND } from './format';

export interface PayslipLineItem {
  label: string;
  sublabel?: string;
  amount: number;
  highlight?: boolean;
}

export interface PayslipData {
  roleLabel: string;
  name: string;
  agentCode: string;
  periodLabel: string;
  metaChips: string[];
  kpiCards: Array<{ label: string; value: string }>;
  items: PayslipLineItem[];
  grossTotal: number;
  deductionLabel: string;
  deductionAmount: number;
  deductionNote?: string;
  netIncome: number;
  gifts: string[];
  footerNote?: string;
}

/**
 * Chuẩn hóa đoạn tên tệp tiếng Việt sang ASCII an toàn cho Windows Explorer, Zalo & ZIP:
 * chuyển đ/Đ trước khi tách dấu Unicode (tránh "Đức" thành "_uc").
 */
export function sanitizeFileNameSegment(raw: string): string {
  return String(raw || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Sinh tên tệp ảnh PNG chuẩn cho Phiếu dự báo thu nhập.
 */
export function buildPayslipPngFileName(data: PayslipData): string {
  const safeName = sanitizeFileNameSegment(data.name) || 'Dai_Ly';
  const safeCode = data.agentCode.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  const parts = ['Phieu_Thu_Nhap', safeName, safeCode].filter(Boolean);
  return `${parts.join('_')}.png`;
}

/**
 * Dựng HTML5 Canvas độ phân giải 1080px cho Phiếu Dự Báo Thu Nhập (tái sử dụng cho tải lẻ PNG & nén ZIP).
 */
export function renderPayslipCanvas(data: PayslipData): HTMLCanvasElement | null {
  const width = 1080;
  const padX = 56;
  const contentW = width - padX * 2;

  // Ước tính chiều cao linh hoạt theo số dòng thu nhập & quà tặng
  const headerH = 195;
  const kpiH = 104;
  const itemRowH = 62;
  const itemsH = Math.max(1, data.items.length) * itemRowH + 74;
  const summaryH = 215;
  const giftsH = data.gifts.length > 0 ? 78 + data.gifts.length * 36 : 0;
  const footerH = 74;
  const height = headerH + kpiH + itemsH + summaryH + giftsH + footerH + 72;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Nền tổng thể
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Header Gradient BVNT Navy -> Blue
  const grad = ctx.createLinearGradient(0, 0, width, headerH);
  grad.addColorStop(0, '#002850');
  grad.addColorStop(0.55, '#003B73');
  grad.addColorStop(1, '#005AA7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, headerH);

  // Dải vàng Gold nhận diện Bảo Việt Nhân Thọ
  ctx.fillStyle = '#D4AF37';
  ctx.fillRect(0, headerH - 6, width, 6);

  // Tiêu đề thương hiệu
  ctx.fillStyle = '#FDE68A';
  ctx.font = '700 20px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText('BẢO VIỆT NHÂN THỌ  •  BVNT INCOME PRO 2026', padX, 46);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText('PHIẾU DỰ BÁO THU NHẬP', padX, 92);

  // Badge Kỳ xét thưởng bên phải
  ctx.save();
  const badgeText = data.periodLabel.toUpperCase();
  ctx.font = '700 20px "Be Vietnam Pro", Arial, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 38;
  roundRect(ctx, width - padX - badgeW, 32, badgeW, 42, 21);
  ctx.fillStyle = 'rgba(212, 175, 55, 0.22)';
  ctx.fill();
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#FEF3C7';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, width - padX - badgeW / 2, 60);
  ctx.restore();

  // Thông tin cá nhân trong header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText(truncateText(ctx, `${data.name}  —  ${data.agentCode}`, contentW), padX, 138);

  ctx.fillStyle = '#BFDBFE';
  ctx.font = '500 18px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText(
    truncateText(ctx, `${data.roleLabel}  •  ${data.metaChips.join('  |  ')}`, contentW),
    padX,
    170
  );

  let y = headerH + 24;

  // Khối KPI Cards
  const cardGap = 16;
  const kpiCount = Math.max(1, data.kpiCards.length);
  const kpiW = (contentW - cardGap * (kpiCount - 1)) / kpiCount;
  data.kpiCards.forEach((kpi, idx) => {
    const x = padX + idx * (kpiW + cardGap);
    roundRect(ctx, x, y, kpiW, 88, 14);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const kpiInnerW = Math.max(40, kpiW - 40);

    ctx.fillStyle = '#64748B';
    ctx.font = '600 15px "Be Vietnam Pro", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, kpi.label, kpiInnerW), x + 20, y + 32);

    ctx.fillStyle = '#003B73';
    ctx.font = '800 24px "Be Vietnam Pro", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, kpi.value, kpiInnerW), x + 20, y + 66);
  });

  y += kpiH + 14;

  // Bảng chi tiết từng khoản thu nhập
  const tableBoxH = itemsH;
  roundRect(ctx, padX, y, contentW, tableBoxH, 16);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Thanh tiêu đề bảng
  ctx.fillStyle = '#EFF6FF';
  roundRectTop(ctx, padX, y, contentW, 52, 16);
  ctx.fill();

  ctx.fillStyle = '#003B73';
  ctx.font = '700 18px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText('CHI TIẾT CÁC KHOẢN THU NHẬP & THƯỞNG', padX + 24, y + 33);

  ctx.textAlign = 'right';
  ctx.fillText('SỐ TIỀN (VNĐ)', width - padX - 24, y + 33);
  ctx.textAlign = 'left';

  let rowY = y + 52;
  data.items.forEach((item, idx) => {
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(padX + 20, rowY);
      ctx.lineTo(width - padX - 20, rowY);
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.fillStyle = item.highlight ? '#003B73' : '#1E293B';
    ctx.font = `${item.highlight ? '700' : '600'} 18px "Be Vietnam Pro", Arial, sans-serif`;
    ctx.fillText(truncateText(ctx, item.label, contentW - 260), padX + 24, rowY + 28);

    if (item.sublabel) {
      ctx.fillStyle = '#64748B';
      ctx.font = '400 14px "Be Vietnam Pro", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, item.sublabel, contentW - 260), padX + 24, rowY + 50);
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = item.amount > 0 ? '#003B73' : '#94A3B8';
    ctx.font = '700 20px "JetBrains Mono", "Be Vietnam Pro", monospace';
    ctx.fillText(formatVND(item.amount), width - padX - 24, rowY + 36);
    ctx.textAlign = 'left';

    rowY += itemRowH;
  });

  y += tableBoxH + 22;

  // Khối Tổng hợp Gross -> Cấn trừ -> Thực nhận Net
  roundRect(ctx, padX, y, contentW, summaryH, 18);
  const sumGrad = ctx.createLinearGradient(padX, y, width - padX, y + summaryH);
  sumGrad.addColorStop(0, '#002850');
  sumGrad.addColorStop(1, '#00498D');
  ctx.fillStyle = sumGrad;
  ctx.fill();

  // Dòng Gross
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 19px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText('TỔNG THU NHẬP TRƯỚC CẤN TRỪ (GROSS)', padX + 28, y + 48);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText(formatVND(data.grossTotal), width - padX - 28, y + 48);
  ctx.textAlign = 'left';

  // Dòng Cấn trừ
  ctx.fillStyle = '#FCA5A5';
  ctx.font = '600 18px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText(truncateText(ctx, data.deductionLabel, contentW - 280), padX + 28, y + 92);
  if (data.deductionNote) {
    ctx.fillStyle = '#93C5FD';
    ctx.font = '400 14px "Be Vietnam Pro", Arial, sans-serif';
    ctx.fillText(truncateText(ctx, data.deductionNote, contentW - 280), padX + 28, y + 114);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = data.deductionAmount > 0 ? '#FCA5A5' : '#86EFAC';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.fillText(
    data.deductionAmount > 0 ? `- ${formatVND(data.deductionAmount)}` : '0 đ',
    width - padX - 28,
    y + 92
  );
  ctx.textAlign = 'left';

  // Đường kẻ vàng Gold
  ctx.beginPath();
  ctx.moveTo(padX + 24, y + 132);
  ctx.lineTo(width - padX - 24, y + 132);
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Dòng THỰC NHẬN NET
  ctx.fillStyle = '#FDE68A';
  ctx.font = '800 22px "Be Vietnam Pro", Arial, sans-serif';
  ctx.fillText('THU NHẬP THỰC NHẬN (NET)', padX + 28, y + 182);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FDE047';
  ctx.font = '800 36px "JetBrains Mono", monospace';
  ctx.fillText(formatVND(data.netIncome), width - padX - 28, y + 184);
  ctx.textAlign = 'left';

  y += summaryH + 20;

  // Quà hiện vật / Chuyến đi (nếu có)
  if (data.gifts.length > 0) {
    roundRect(ctx, padX, y, contentW, giftsH - 12, 14);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.strokeStyle = '#D4AF37';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#92400E';
    ctx.font = '700 18px "Be Vietnam Pro", Arial, sans-serif';
    ctx.fillText('QUÀ HIỆN VẬT & CHUYẾN ĐI THI ĐUA ĐẠT ĐƯỢC:', padX + 24, y + 36);

    data.gifts.forEach((gift, i) => {
      ctx.fillStyle = '#78350F';
      ctx.font = '600 17px "Be Vietnam Pro", Arial, sans-serif';
      ctx.fillText(truncateText(ctx, `•  ${gift}`, contentW - 56), padX + 30, y + 70 + i * 34);
    });
    y += giftsH + 8;
  }

  // Chân trang
  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px "Be Vietnam Pro", Arial, sans-serif';
  const ts = new Date().toLocaleString('vi-VN');
  ctx.fillText(
    truncateText(
      ctx,
      data.footerNote || 'Số liệu mang tính chất tính toán & dự báo theo Chính sách BVNT 2026.',
      contentW - 260
    ),
    padX,
    y + 24
  );
  ctx.textAlign = 'right';
  ctx.fillText(`Xuất lúc: ${ts}`, width - padX, y + 24);

  return canvas;
}

/**
 * Kết xuất Phiếu Dự Báo Thu Nhập thành mảng byte PNG (1080px) để nén trọn bộ vào tệp .zip gửi Zalo.
 */
export async function renderPayslipPngBytes(data: PayslipData): Promise<Uint8Array> {
  const canvas = renderPayslipCanvas(data);
  if (!canvas) {
    throw new Error('Không thể khởi tạo Canvas 2D để tạo ảnh phiếu thu nhập.');
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => resolve(b), 'image/png', 1.0);
    } else {
      resolve(null);
    }
  });
  if (blob) {
    const ab = await blob.arrayBuffer();
    return new Uint8Array(ab);
  }
  // Fallback giải mã dataURL nếu trình duyệt/môi trường không hỗ trợ toBlob
  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const base64 = dataUrl.split(',')[1] || '';
  const binStr = atob(base64);
  const out = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    out[i] = binStr.charCodeAt(i);
  }
  return out;
}

/**
 * Tải xuống trực tiếp Phiếu Dự Báo Thu Nhập độ phân giải cao (Retina PNG 1080px) gửi nhóm Zalo.
 */
export function downloadPayslipAsPng(data: PayslipData): void {
  const canvas = renderPayslipCanvas(data);
  if (!canvas) return;

  // Tải file PNG (gắn vào DOM đảm bảo chạy ổn định trên Firefox/Safari/Mobile)
  const link = document.createElement('a');
  link.download = buildPayslipPngFileName(data);
  link.href = canvas.toDataURL('image/png', 1.0);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function roundRectTop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 3 && ctx.measureText(`${result}...`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
}
