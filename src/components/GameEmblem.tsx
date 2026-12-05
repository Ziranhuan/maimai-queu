import React from 'react';
import type { GameIconType } from '../types/queue';

interface GameEmblemProps {
  type: GameIconType;
  size?: number;
  className?: string;
}

/**
 * Precision geometric controller emblems drawn for each rhythm-game cabinet:
 * - maimai: 8-button circular touch ring & center monitor ring
 * - chunithm: 8-segment ground slider + twin infrared air towers
 * - ongeki: 3+3 left/right lane buttons + central lever diamond + side walls
 * - sdvx: twin rotary VOL knobs + 4 BT keys + 2 FX bars
 * - generic: geometric arcade soundwave & play ring
 */
export const GameEmblem: React.FC<GameEmblemProps> = ({ type, size = 26, className }) => {
  switch (type) {
    case 'maimai':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Outer octagonal cabinet ring */}
          <circle cx="16" cy="16" r="12.5" stroke="currentColor" strokeWidth="2.1" />
          {/* Inner touch screen circle */}
          <circle cx="16" cy="16" r="6.4" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.6" />
          {/* 8 maimai outer button nodes positioned at 22.5 deg offsets */}
          <circle cx="20.8" cy="4.5" r="1.5" fill="currentColor" />
          <circle cx="27.5" cy="11.2" r="1.5" fill="currentColor" />
          <circle cx="27.5" cy="20.8" r="1.5" fill="currentColor" />
          <circle cx="20.8" cy="27.5" r="1.5" fill="currentColor" />
          <circle cx="11.2" cy="27.5" r="1.5" fill="currentColor" />
          <circle cx="4.5" cy="20.8" r="1.5" fill="currentColor" />
          <circle cx="4.5" cy="11.2" r="1.5" fill="currentColor" />
          <circle cx="11.2" cy="4.5" r="1.5" fill="currentColor" />
          {/* Center tap star node */}
          <circle cx="16" cy="16" r="2.2" fill="currentColor" />
        </svg>
      );

    case 'chunithm':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Left & right air sensor towers */}
          <rect x="3" y="5" width="3" height="14" rx="1.5" fill="currentColor" fillOpacity="0.85" />
          <rect x="26" y="5" width="3" height="14" rx="1.5" fill="currentColor" fillOpacity="0.85" />
          {/* Air beams */}
          <path d="M8.5 8.5H23.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2.5 2.5" />
          <path d="M10.5 13H21.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.65" />
          {/* Ground slider bar */}
          <rect x="3" y="21" width="26" height="6.5" rx="2" stroke="currentColor" strokeWidth="1.9" />
          <line x1="9.5" y1="21" x2="9.5" y2="27.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="16" y1="21" x2="16" y2="27.5" stroke="currentColor" strokeWidth="1.4" />
          <line x1="22.5" y1="21" x2="22.5" y2="27.5" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );

    case 'ongeki':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Side wall buttons */}
          <rect x="2.5" y="9" width="2.8" height="14" rx="1.4" fill="currentColor" fillOpacity="0.55" />
          <rect x="26.7" y="9" width="2.8" height="14" rx="1.4" fill="currentColor" fillOpacity="0.55" />
          {/* Central character lever */}
          <path d="M16 6L20.5 10.5L16 15L11.5 10.5L16 6Z" stroke="currentColor" strokeWidth="1.9" />
          <circle cx="16" cy="10.5" r="1.4" fill="currentColor" />
          {/* 3 + 3 button row */}
          <rect x="7" y="19" width="3.5" height="6.5" rx="1" fill="currentColor" />
          <rect x="11.6" y="19" width="3.5" height="6.5" rx="1" fill="currentColor" fillOpacity="0.72" />
          <rect x="16.9" y="19" width="3.5" height="6.5" rx="1" fill="currentColor" fillOpacity="0.72" />
          <rect x="21.5" y="19" width="3.5" height="6.5" rx="1" fill="currentColor" />
        </svg>
      );

    case 'sdvx':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          {/* Twin VOL rotary knobs */}
          <circle cx="8.5" cy="9.5" r="4" stroke="currentColor" strokeWidth="2" />
          <circle cx="8.5" cy="9.5" r="1.2" fill="currentColor" />
          <circle cx="23.5" cy="9.5" r="4" stroke="currentColor" strokeWidth="2" />
          <circle cx="23.5" cy="9.5" r="1.2" fill="currentColor" />
          {/* 4 BT keys */}
          <rect x="5" y="16.5" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.7" />
          <rect x="10.9" y="16.5" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.7" />
          <rect x="16.7" y="16.5" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.7" />
          <rect x="22.6" y="16.5" width="4.4" height="4.4" rx="1" stroke="currentColor" strokeWidth="1.7" />
          {/* 2 FX bars */}
          <rect x="7" y="23.5" width="7.2" height="3.2" rx="1.2" fill="currentColor" />
          <rect x="17.8" y="23.5" width="7.2" height="3.2" rx="1.2" fill="currentColor" />
        </svg>
      );

    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <rect x="4" y="5" width="24" height="22" rx="5" stroke="currentColor" strokeWidth="2" />
          <path d="M10 19V13M14 21V11M18 18V14M22 20V12" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
  }
};

/** Subtle IC-card gold contact pad motif for PVC queue cards */
export const IcChipMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    width="20"
    height="15"
    viewBox="0 0 20 15"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    <rect x="0.75" y="0.75" width="18.5" height="13.5" rx="2.5" stroke="currentColor" strokeWidth="1.2" />
    <line x1="6.5" y1="1" x2="6.5" y2="14" stroke="currentColor" strokeWidth="1" />
    <line x1="13.5" y1="1" x2="13.5" y2="14" stroke="currentColor" strokeWidth="1" />
    <line x1="1" y1="7.5" x2="6.5" y2="7.5" stroke="currentColor" strokeWidth="1" />
    <line x1="13.5" y1="7.5" x2="19" y2="7.5" stroke="currentColor" strokeWidth="1" />
  </svg>
);
