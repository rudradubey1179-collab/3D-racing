import { CAR_PRESETS, LAP_OPTIONS } from '../game/types';

interface TitleOverlayProps {
  selectedCarId: string;
  selectedLaps: number;
  onSelectCar: (id: string) => void;
  onSelectLaps: (laps: number) => void;
  onStartRace: () => void;
}

export function TitleOverlay({
  selectedCarId,
  selectedLaps,
  onSelectCar,
  onSelectLaps,
  onStartRace,
}: TitleOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col items-center justify-between px-6 py-8 sm:py-10">
      {/* Upper calm-sky title lockup + primary action */}
      <div className="flex flex-col items-center gap-6 pt-4 sm:pt-8">
        <div className="flex flex-col items-center gap-2">
          <svg
            viewBox="0 0 360 76"
            className="h-14 w-auto sm:h-16 drop-shadow-[0_3px_16px_rgba(0,0,0,0.68)]"
            role="img"
            aria-label="SOLARIS GT"
          >
            {/* Minimal horizon sun emblem */}
            <g transform="translate(180, 12)">
              <line x1="-54" y1="6" x2="54" y2="6" stroke="#f5f5f7" strokeWidth="1.5" strokeOpacity="0.65" />
              <path d="M-12 6 A12 12 0 0 1 12 6" fill="none" stroke="#ff9f0a" strokeWidth="2.2" />
              <circle cx="0" cy="6" r="2.2" fill="#ff9f0a" />
            </g>
            {/* Crisp geometric sans-serif title */}
            <text
              x="180"
              y="58"
              textAnchor="middle"
              fill="#f5f5f7"
              fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', system-ui, sans-serif"
              fontSize="44"
              fontWeight="300"
              letterSpacing="12"
            >
              SOLARIS
            </text>
          </svg>
        </div>

        <button
          type="button"
          data-start="true"
          onClick={(e) => {
            e.currentTarget.blur();
            onStartRace();
          }}
          className="pointer-events-auto spring-press flex h-12 min-w-[164px] cursor-pointer items-center justify-center rounded-full bg-[#ff9f0a] px-9 text-[15px] font-semibold tracking-[0.18em] text-[#0a0a0c] shadow-[0_8px_28px_rgba(255,159,10,0.28)] hover:bg-[#ffb340]"
        >
          RACE
        </button>
      </div>

      {/* Bottom compact selector + flat control hint line */}
      <div className="flex flex-col items-center gap-4 pb-1">
        <div
          className="pointer-events-auto flex items-center gap-3 rounded-full border border-white/12 bg-[rgba(14,14,18,0.74)] p-1"
          aria-label="Race setup"
        >
          {/* Car paint swatches */}
          <div className="flex items-center gap-1.5 pl-2 pr-1" role="radiogroup" aria-label="Car color">
            {CAR_PRESETS.map((preset) => {
              const active = preset.id === selectedCarId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={preset.name}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectCar(preset.id);
                  }}
                  className={`spring-press flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border ${
                    active ? 'border-[#ff9f0a] bg-white/12' : 'border-transparent hover:bg-white/8'
                  }`}
                >
                  <span
                    className="h-4 w-4 rounded-full border border-white/25"
                    style={{ backgroundColor: preset.bodyColor }}
                  />
                </button>
              );
            })}
          </div>

          <span className="h-5 w-px bg-white/12" aria-hidden="true" />

          {/* Concentric segmented lap selector (outer p-1 = 4px, inner rounded-full) */}
          <div className="flex items-center gap-1" role="radiogroup" aria-label="Laps">
            {LAP_OPTIONS.map((laps) => {
              const active = laps === selectedLaps;
              return (
                <button
                  key={laps}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSelectLaps(laps);
                  }}
                  className={`spring-press tabular-nums flex h-8 cursor-pointer items-center justify-center rounded-full px-3 text-[12px] font-medium ${
                    active
                      ? 'bg-[#f5f5f7] text-[#0a0a0c]'
                      : 'text-[#c7c7cf] hover:bg-white/8 hover:text-[#f5f5f7]'
                  }`}
                >
                  {laps}L
                </button>
              );
            })}
          </div>
        </div>

        <p className="hud-text-shadow text-[11px] font-medium tracking-[0.08em] text-[#f5f5f7]/78">
          WASD Drive · Space Drift · Shift Boost · C Camera · R Reset · Esc Pause
        </p>
      </div>
    </div>
  );
}
