import type { FC } from 'react';

export interface LiquidDragImage {
  src: string;
  alt?: string;
}

export interface LiquidDragProps {
  images: LiquidDragImage[];
  interval?: number;
  transitionDuration?: number;
  distortion?: number;
  dispersion?: number;
  shine?: number;
  isDark?: boolean;
  className?: string;
  ariaLabel?: string;
}

declare const LiquidDrag: FC<LiquidDragProps>;
export default LiquidDrag;
