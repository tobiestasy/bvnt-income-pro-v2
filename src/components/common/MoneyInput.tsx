import React, { useState, useEffect, useRef } from 'react';
import { formatMillion, formatVND, parseMoneyInput } from '../../utils/format';

interface MoneyInputProps {
  value: number;
  onChange: (vndValue: number) => void;
  unitMode: 'million' | 'vnd';
  placeholder?: string;
  className?: string;
  maxVnd?: number;
  disabled?: boolean;
}

/**
 * Ô nhập tiền thông minh: hỗ trợ nhập nhanh theo Triệu đồng (vd: 18,5) hoặc VNĐ (vd: 18500000),
 * đồng thời nhận diện hậu tố "tr" hoặc "k".
 */
export const MoneyInput: React.FC<MoneyInputProps> = ({
  value,
  onChange,
  unitMode,
  placeholder,
  className = '',
  maxVnd,
  disabled = false,
}) => {
  const formatDisplay = (vnd: number): string => {
    if (!vnd) return '';
    if (unitMode === 'million') {
      const m = vnd / 1_000_000;
      return Number.isInteger(m) ? String(m) : String(Number(m.toFixed(3)));
    }
    return String(Math.round(vnd));
  };

  const [draft, setDraft] = useState<string>(() => formatDisplay(value));
  const [focused, setFocused] = useState(false);
  const initialValueRef = useRef<number>(value);
  const skipBlurCommitRef = useRef<boolean>(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatDisplay(value));
    }
  }, [value, unitMode, focused]);

  const commit = (rawText: string) => {
    let parsed = parseMoneyInput(rawText, unitMode);
    if (parsed < 0) parsed = 0;
    if (maxVnd !== undefined && parsed > maxVnd) parsed = maxVnd;
    onChange(parsed);
    setDraft(formatDisplay(parsed));
  };

  return (
    <div className="relative">
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={draft}
        placeholder={placeholder ?? (unitMode === 'million' ? '0 (trđ)' : '0 (VNĐ)')}
        onFocus={(e) => {
          initialValueRef.current = value;
          skipBlurCommitRef.current = false;
          setFocused(true);
          e.target.select();
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          const parsed = parseMoneyInput(e.target.value, unitMode);
          if (Number.isFinite(parsed) && parsed >= 0) {
            onChange(maxVnd !== undefined ? Math.min(parsed, maxVnd) : parsed);
          }
        }}
        onBlur={() => {
          setFocused(false);
          if (skipBlurCommitRef.current) {
            skipBlurCommitRef.current = false;
            return;
          }
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            commit(draft);
            setFocused(false);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            const initial = initialValueRef.current;
            skipBlurCommitRef.current = true;
            setDraft(formatDisplay(initial));
            onChange(initial);
            setFocused(false);
            (e.target as HTMLInputElement).blur();
          }
        }}
        className={`input-bvnt pr-10 text-right font-mono ${className}`}
        title={`Giá trị hiện tại: ${formatVND(value)} (${formatMillion(value)})`}
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400">
        {unitMode === 'million' ? 'trđ' : 'đ'}
      </span>
    </div>
  );
};
