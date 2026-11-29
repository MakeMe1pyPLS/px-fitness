import React, { useId } from 'react';

/** PX logo mark: dark tile, orange gradient border band, white P, orange X. Same art as brand/px-icon.svg. */
export function PxMark({ size = 40, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg className={`px-mark ${className}`} width={size} height={size} viewBox="0 0 512 512" aria-hidden>
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffb070" /><stop offset="0.45" stopColor="#ff5a1f" /><stop offset="1" stopColor="#b8330c" /></linearGradient>
        <linearGradient id={`x${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ff7a3d" /><stop offset="1" stopColor="#ff5a1f" /></linearGradient>
        <radialGradient id={`g${id}`} cx="0.5" cy="0.35" r="0.75"><stop offset="0" stopColor="#2a1a12" /><stop offset="1" stopColor="#0a0a0a" /></radialGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#b${id})`} />
      <rect x="30" y="30" width="452" height="452" rx="90" fill={`url(#g${id})`} />
      <path fill="#fff" fillRule="evenodd" d="M104 150H204A72 72 0 0 1 204 294H162V362H104ZM162 198H200A24 24 0 0 1 200 246H162Z" />
      <path fill={`url(#x${id})`} d="M284 150H344L414 362H354ZM354 150H414L344 362H284Z" />
    </svg>
  );
}
