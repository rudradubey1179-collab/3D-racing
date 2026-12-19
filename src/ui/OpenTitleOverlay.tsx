import React from 'react';
import { Play, Car } from 'lucide-react';

interface OpenTitleOverlayProps {
  onDrive: () => void;
  onGarage: () => void;
}

export const OpenTitleOverlay: React.FC<OpenTitleOverlayProps> = ({
  onDrive,
  onGarage,
}) => {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-10 sm:py-12">
      {/* Upper calm sky title lockup */}
      <div className="mt-2 flex flex-col items-center sm:mt-4">
        <svg
          width="320"
          height="58"
          viewBox="0 0 320 58"
          fill="none"
          aria-label="SOLARIS"
          className="h-auto w-[230px] sm:w-[320px] hud-text-shadow"
        >
          <text
            x="160"
            y="41"
            textAnchor="middle"
            fill="#F5F5F7"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif"
            fontSize="44"
            fontWeight="700"
            letterSpacing="11"
          >
            SOLARIS
          </text>
          <rect x="132" y="51" width="56" height="3" rx="1.5" fill="#FF9F0A" />
        </svg>
      </div>

      {/* Bottom clear action cluster keeping the hero car unobstructed */}
      <div className="mb-2 flex flex-col items-center gap-4 sm:mb-4">
        <div className="pointer-events-auto flex items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onDrive}
            className="spring-press flex h-12 items-center gap-2.5 rounded-full bg-[#FF9F0A] px-8 text-[15px] font-semibold tracking-[0.06em] text-[#111114] transition-colors duration-150 hover:bg-[#ffb033] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A]"
          >
            <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
            DRIVE
          </button>

          <button
            type="button"
            onClick={onGarage}
            className="spring-press flex h-12 items-center gap-2 rounded-full border border-white/20 bg-[rgba(18,18,22,0.72)] px-6 text-[14px] font-medium tracking-[0.04em] text-[#F5F5F7] transition-colors duration-150 hover:border-white/35 hover:bg-[rgba(28,28,34,0.84)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A]"
          >
            <Car className="h-4 w-4" strokeWidth={1.75} />
            GARAGE
          </button>
        </div>

        <div className="hidden items-center gap-5 text-[11px] font-medium tracking-[0.06em] text-white/70 hud-text-shadow sm:flex">
          <span>WASD DRIVE</span>
          <span>SPACE DRIFT</span>
          <span>SHIFT BOOST</span>
          <span>V CARS</span>
          <span>M MAP</span>
        </div>
      </div>
    </div>
  );
};
