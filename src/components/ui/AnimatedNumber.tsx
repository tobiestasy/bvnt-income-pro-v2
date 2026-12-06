import React, { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';

interface AnimatedNumberProps {
  value: number;
  formatter?: (val: number) => string;
  duration?: number;
  className?: string;
}

/**
 * Hiển thị con số KPI tự động chạy đếm mượt mà (60fps) khi dữ liệu thay đổi,
 * tự động tôn trọng tùy chọn `prefers-reduced-motion` của hệ điều hành.
 */
export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  formatter = (v) => Math.round(v).toLocaleString('vi-VN'),
  duration = 0.45,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeTarget);

  useEffect(() => {
    if (prefersReduced) {
      setDisplayValue(safeTarget);
      return;
    }
    const startVal = Number.isFinite(displayValue) ? displayValue : 0;
    if (Math.abs(startVal - safeTarget) < 0.01) {
      setDisplayValue(safeTarget);
      return;
    }
    const controls = animate(startVal, safeTarget, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplayValue(latest),
      onComplete: () => setDisplayValue(safeTarget),
    });
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeTarget, duration, prefersReduced]);

  return <span className={`tabular-nums ${className}`}>{formatter(displayValue)}</span>;
};
