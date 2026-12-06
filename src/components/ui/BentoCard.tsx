import React from 'react';
import { cn } from '../../lib/cn';

interface BentoCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const PAD_MAP: Record<NonNullable<BentoCardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export const BentoCard = React.forwardRef<HTMLDivElement, BentoCardProps>(
  ({ children, hover = false, padding = 'md', className, ...rest }, ref) => {
    return (
      <div
        ref={ref}
        className={cn(
          hover ? 'bento-card-hover' : 'bento-card',
          PAD_MAP[padding],
          className
        )}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

BentoCard.displayName = 'BentoCard';
