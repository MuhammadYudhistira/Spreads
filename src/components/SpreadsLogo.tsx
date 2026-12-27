import React from 'react';

interface SpreadsLogoProps {
  /** Height of the icon mark in pixels */
  size?: number;
  showWordmark?: boolean;
  /** Scales down slightly on narrow mobile screens */
  responsive?: boolean;
  className?: string;
}

export const SpreadsLogo: React.FC<SpreadsLogoProps> = ({
  size = 26,
  showWordmark = true,
  responsive = false,
  className = '',
}) => {
  return (
    <span
      className={`inline-flex items-center select-none ${
        responsive ? 'gap-1.5 sm:gap-2' : 'gap-2'
      } ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${
          responsive ? 'w-[22px] h-[22px] sm:w-[26px] sm:h-[26px]' : ''
        }`}
      >
        {/* Upper forest page-leaf (#3B624F) */}
        <path
          d="M5.6 32.2C4.4 32.4 3.5 31.4 3.8 30.2L6.6 19.6C8.1 13.8 12.9 9.6 18.9 8.7L39.6 5.6C40.8 5.4 41.8 6.4 41.4 7.6L39.2 15.6C38.3 19.1 35.4 21.6 31.8 22.1L23.3 23.3C18.2 24.0 14.1 27.1 11.7 31.3L5.6 32.2Z"
          fill="#3B624F"
        />
        {/* Lower sage-mint page-leaf (#7AAF91) */}
        <path
          d="M42.4 15.8C43.6 15.6 44.5 16.6 44.2 17.8L41.4 28.4C39.9 34.2 35.1 38.4 29.1 39.3L8.4 42.4C7.2 42.6 6.2 41.6 6.6 40.4L8.8 32.4C9.7 28.9 12.6 26.4 16.2 25.9L24.7 24.7C29.8 24.0 33.9 20.9 36.3 16.7L42.4 15.8Z"
          fill="#7AAF91"
        />
      </svg>

      {showWordmark && (
        <span
          style={responsive ? undefined : { fontSize: Math.round(size * 0.82) }}
          className={`font-bold tracking-[-0.03em] text-[#192821] leading-none ${
            responsive ? 'text-[17px] sm:text-[21px]' : ''
          }`}
        >
          Spreads
        </span>
      )}
    </span>
  );
};
