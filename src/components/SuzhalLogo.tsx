'use client';

import React from 'react';

interface SuzhalLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'hero';
  showThread?: boolean;
  animatedThread?: boolean;
  variant?: 'color' | 'white' | 'mono';
  className?: string;
  withTagline?: boolean;
}

/**
 * Suzhal (சுழல்) Signature Wordmark: கைமணம்
 * - Anek Tamil ExtraBold, Indigo #23386B
 * - Signature pulli (dot) on final 'ம்' is a 3-turn gold coil (#D9A21B)
 * - Gold hairline thread beneath the word
 */
export function SuzhalLogo({
  size = 'md',
  showThread = true,
  animatedThread = false,
  variant = 'color',
  className = '',
  withTagline = false,
}: SuzhalLogoProps) {
  const isWhite = variant === 'white';
  const isMono = variant === 'mono';

  const textColor = isWhite ? '#FFFFFF' : isMono ? '#1B1F2A' : '#23386B';
  const goldColor = isWhite ? '#FFFFFF' : isMono ? '#1B1F2A' : '#D9A21B';

  const sizeClasses = {
    sm: 'text-lg',
    md: 'text-2xl',
    lg: 'text-3xl',
    hero: 'text-4xl sm:text-5xl md:text-6xl',
  };

  const coilSizes = {
    sm: 8,
    md: 10,
    lg: 14,
    hero: 20,
  };

  const coilRadius = coilSizes[size];

  return (
    <div className={`inline-flex flex-col select-none ${className}`}>
      <div className="relative inline-flex items-center gap-1.5">
        {/* Main Tamil Live Text Wordmark: கைமணம் */}
        <span
          className={`font-tamil font-extrabold tracking-normal ${sizeClasses[size]} leading-none select-text`}
          style={{ color: textColor }}
        >
          கைமணம்
        </span>

        {/* Suzhal Gold Coil Accent */}
        <span className="inline-flex items-center justify-center shrink-0" aria-hidden="true">
          {size === 'sm' ? (
            <span
              className="block rounded-full"
              style={{
                width: '6px',
                height: '6px',
                backgroundColor: goldColor,
              }}
            />
          ) : (
            <svg
              width={coilRadius}
              height={coilRadius}
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="overflow-visible"
              style={{ width: `${coilRadius}px`, height: `${coilRadius}px` }}
            >
              <path
                d="M12 12C12.5 12 13 11.5 13 11C13 9.89543 12.1046 9 11 9C9.34315 9 8 10.3431 8 12C8 14.2091 9.79086 16 12 16C14.7614 16 17 13.7614 17 11C17 7.68629 14.3137 5 11 5C7.13401 5 4 8.13401 4 12C4 16.9706 8.02944 21 13 21"
                stroke={goldColor}
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
          )}
        </span>
      </div>

      {/* Suzhal Gold Hairline Thread Running Beneath the Word */}
      {showThread && (
        <div className="w-full relative mt-1">
          {animatedThread ? (
            <svg
              className="w-full h-3 overflow-visible"
              viewBox="0 0 300 12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M 2 4 Q 40 10 90 4 T 180 6 T 270 4 Q 285 3 298 6"
                stroke={goldColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                className="animate-spiral-draw"
              />
            </svg>
          ) : (
            <div
              className="h-[2px] w-full rounded-full"
              style={{ backgroundColor: goldColor }}
            />
          )}
        </div>
      )}

      {/* Official Tamil Tagline (Displayed conditionally on landing/login/splash/invoice footer) */}
      {withTagline && (
        <p className="font-tamil text-xs sm:text-sm text-[#1B1F2A] mt-2 font-medium leading-relaxed">
          <span className="hidden sm:inline">
            கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!
          </span>
          <span className="inline sm:hidden flex flex-col space-y-0.5">
            <span>கிராமத்து மணம்,</span>
            <span>பாட்டியின் கைப்பக்குவம்,</span>
            <span>அன்பும் மொறுமொறுப்பும்!</span>
          </span>
        </p>
      )}
    </div>
  );
}
