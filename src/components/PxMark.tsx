import React from 'react';

/** PX-Fitness logo (the client's own mark) on a dark tile with the orange gradient border.
 *  Source art: brand/px-logo-original.jpg → public/icon-*.png (see brand/README.md). */
export function PxMark({ size = 40, className = '' }: { size?: number; className?: string }) {
  return <img className={`px-mark ${className}`} src={size > 96 ? '/icon-512.png' : '/icon-192.png'} width={size} height={size} alt="" aria-hidden decoding="async" />;
}
