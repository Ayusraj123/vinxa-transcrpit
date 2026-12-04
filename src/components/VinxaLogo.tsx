import { useState } from 'react';

interface VinxaLogoProps {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'auto' | 'light';
}

export function VinxaLogo({
  compact = false,
  size = 'md',
  tone = 'auto',
}: VinxaLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const boxSize =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const titleColor =
    tone === 'light'
      ? 'text-white'
      : 'text-slate-900 dark:text-slate-100';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`${boxSize} rounded-lg overflow-hidden shrink-0 bg-gradient-to-br from-[#2563EB] via-[#F97316] to-[#F59E0B] flex items-center justify-center shadow-sm ring-1 ring-white/15`}
      >
        {!imgFailed ? (
          <img
            src="/src/assets/images/vinxa_brand_logo_1796368320938.jpg"
            alt="Vinxa Transcript logo"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <svg
            viewBox="0 0 36 36"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full"
            aria-hidden="true"
          >
            <rect width="36" height="36" rx="8" fill="#0F172A" />
            <rect x="8.5" y="12" width="2.6" height="10" rx="1.3" fill="#3B82F6" />
            <rect x="13" y="9.5" width="2.6" height="15" rx="1.3" fill="#F97316" />
            <path
              d="M17.2 11.5L19.9 24.5L22.6 11.5"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <rect x="24.6" y="10.5" width="2.6" height="13" rx="1.3" fill="#FBBF24" />
          </svg>
        )}
      </span>

      {!compact && (
        <span
          className={`font-display font-bold tracking-tight leading-none ${
            size === 'lg' ? 'text-base' : 'text-[15px]'
          } ${titleColor}`}
        >
          Vinxa Transcript
        </span>
      )}
    </span>
  );
}
