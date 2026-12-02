import React from 'react';

export const BrandLogo: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'md' }) => {
  const iconSize = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
  const textSize = size === 'sm' ? 'text-base' : 'text-lg';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <svg
        className={iconSize}
        viewBox="0 0 512 512"
        fill="none"
        aria-hidden="true"
      >
        <rect width="512" height="512" rx="112" fill="#121626" />
        <rect
          x="16"
          y="16"
          width="480"
          height="480"
          rx="98"
          stroke="#8B5CF6"
          strokeOpacity="0.4"
          strokeWidth="12"
        />
        <rect
          x="128"
          y="124"
          width="160"
          height="264"
          rx="24"
          fill="#0B0D17"
          stroke="#38BDF8"
          strokeWidth="18"
        />
        <path d="M318 194L388 152V360L318 318V194Z" fill="#8B5CF6" />
        <path d="M186 208L248 256L186 304V208Z" fill="#F8FAFC" />
      </svg>
      <span className={`font-display font-bold tracking-tight text-[#F8FAFC] ${textSize}`}>
        ClipPilot AI
      </span>
    </span>
  );
};
