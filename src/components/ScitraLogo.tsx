interface ScitraLogoProps {
  variant?: 'dark' | 'light';
  compact?: boolean;
}

export function ScitraLogo({ variant = 'light', compact = false }: ScitraLogoProps) {
  const textColor = variant === 'light' ? 'text-white' : 'text-[#051336]';
  const subColor = variant === 'light' ? 'text-slate-300' : 'text-slate-600';

  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="Scitra corporate emblem"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="34"
          height="34"
          rx="4"
          fill={variant === 'light' ? '#0A1F4D' : '#051336'}
          stroke="#1C9AD6"
          strokeWidth="1.5"
        />
        {/* Molecular / Industrial Hex Precision Mark */}
        <path
          d="M18 7L26.66 12V22L18 27L9.34 22V12L18 7Z"
          stroke="#1C9AD6"
          strokeWidth="1.75"
          fill="none"
        />
        <path
          d="M18 11.5L22.76 14.25V19.75L18 22.5L13.24 19.75V14.25L18 11.5Z"
          fill="#0076BA"
        />
        <circle cx="18" cy="17" r="2.2" fill="#FFFFFF" />
        <rect x="25.5" y="9" width="3.5" height="3.5" rx="0.75" fill="#D41D26" />
      </svg>

      {!compact && (
        <div className="min-w-0 leading-tight">
          <div
            className={`font-semibold tracking-tight text-sm whitespace-nowrap ${textColor}`}
          >
            Scitra R&amp;D Platform
          </div>
          <div className={`text-[11px] whitespace-nowrap ${subColor}`}>
            Formulation &amp; Material Intelligence
          </div>
        </div>
      )}
    </div>
  );
}
