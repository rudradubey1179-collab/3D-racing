import { useEffect, useState } from 'react';
import { Volume2, VolumeX, Pause, RotateCcw } from 'lucide-react';
import type { HudSnapshot, InputState } from '../game/types';
import type { MinimapPoint } from '../game/trackMath';
import { formatRaceTime } from '../game/raceRules';

interface RaceHudProps {
  hud: HudSnapshot;
  minimapPoints: MinimapPoint[];
  onToggleMute: () => void;
  onReset: () => void;
  onPause: () => void;
  onTouchControl: (key: keyof InputState, pressed: boolean) => void;
}

export function RaceHud({
  hud,
  minimapPoints,
  onToggleMute,
  onReset,
  onPause,
  onTouchControl,
}: RaceHudProps) {
  const [isTouch, setIsTouch] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(pointer: coarse)');
    setIsTouch(Boolean(mq?.matches || navigator.maxTouchPoints > 0));
  }, []);

  const polylinePts = minimapPoints
    .map((pt) => `${(pt.x * 100).toFixed(1)},${(pt.y * 100).toFixed(1)}`)
    .join(' ');

  const gearLabel = hud.gear === -1 ? 'R' : String(hud.gear);
  const boostPct = Math.round(Math.max(0, Math.min(1, hud.boost)) * 100);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none">
      {/* Top-Left: Position & Lap (floating high-contrast text) */}
      <div className="hud-text-shadow absolute left-5 top-4 flex items-baseline gap-6 sm:left-7 sm:top-6">
        <div className="flex flex-col">
          <span className="text-[10px] font-semibold tracking-[0.16em] text-white/65">POS</span>
          <div className="tabular-nums flex items-baseline leading-none">
            <span className="text-[36px] font-semibold tracking-tight text-[#f5f5f7] sm:text-[42px]">
              {hud.position}
            </span>
            <span className="ml-0.5 text-[16px] font-medium text-white/55">/{hud.totalCars}</span>
          </div>
        </div>

        <div className="flex flex-col">
          <span className="text-[10px] font-semibold tracking-[0.16em] text-white/65">LAP</span>
          <div className="tabular-nums flex items-baseline leading-none">
            <span className="text-[36px] font-semibold tracking-tight text-[#f5f5f7] sm:text-[42px]">
              {hud.lap}
            </span>
            <span className="ml-0.5 text-[16px] font-medium text-white/55">/{hud.totalLaps}</span>
          </div>
        </div>
      </div>

      {/* Top-Right: Timer + minimal icon controls */}
      <div className="absolute right-5 top-4 flex items-center gap-3 sm:right-7 sm:top-6">
        <div className="hud-text-shadow tabular-nums text-[22px] font-medium tracking-tight text-[#f5f5f7] sm:text-[26px]">
          {formatRaceTime(hud.elapsedMs)}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="spring-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-[rgba(14,14,18,0.62)] text-[#f5f5f7] hover:bg-[rgba(24,24,30,0.82)]"
          >
            {hud.muted ? <VolumeX size={16} strokeWidth={1.75} /> : <Volume2 size={16} strokeWidth={1.75} />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Reset to track"
            onClick={(e) => {
              e.currentTarget.blur();
              onReset();
            }}
            className="spring-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-[rgba(14,14,18,0.62)] text-[#f5f5f7] hover:bg-[rgba(24,24,30,0.82)]"
          >
            <RotateCcw size={15} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause race"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="spring-press flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-[rgba(14,14,18,0.62)] text-[#f5f5f7] hover:bg-[rgba(24,24,30,0.82)]"
          >
            <Pause size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Center Contextual Flash: Countdown / WRONG WAY / FINAL LAP / GO */}
      {(hud.countdownValue !== null || hud.bannerText) && (
        <div className="absolute inset-x-0 top-[42%] flex justify-center">
          <span
            className={`hud-text-shadow tabular-nums font-semibold tracking-[0.14em] ${
              hud.countdownValue !== null
                ? 'text-[76px] text-[#f5f5f7] sm:text-[96px]'
                : hud.wrongWay
                  ? 'text-[34px] text-[#ff453a] sm:text-[42px]'
                  : 'text-[40px] text-[#ff9f0a] sm:text-[52px]'
            }`}
          >
            {hud.countdownValue !== null ? hud.countdownValue : hud.bannerText}
          </span>
        </div>
      )}

      {/* Auto-fading first-race control hint (desktop/landscape only) */}
      {hud.showControlsHint && !isTouch && (
        <div className="absolute inset-x-0 bottom-8 hidden justify-center transition-opacity duration-500 sm:flex">
          <p className="hud-text-shadow text-[12px] font-medium tracking-[0.08em] text-white/85">
            WASD Drive · Space Drift · Shift Boost · C Camera · R Reset
          </p>
        </div>
      )}

      {/* Bottom-Left: Subtle translucent single-line track minimap */}
      <div className="absolute bottom-5 left-5 sm:bottom-6 sm:left-7" aria-hidden="true">
        <svg
          viewBox="0 0 100 100"
          className="h-24 w-24 opacity-85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)] sm:h-28 sm:w-28"
        >
          <polygon
            points={polylinePts}
            fill="none"
            stroke="rgba(245,245,247,0.34)"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          {hud.minimapDots.map((dot) => (
            <circle
              key={dot.id}
              cx={dot.x * 100}
              cy={dot.y * 100}
              r={dot.isPlayer ? 4.4 : 3.0}
              fill={dot.color}
              stroke="#0a0a0c"
              strokeWidth="1"
            />
          ))}
        </svg>
      </div>

      {/* Bottom-Right: Speedometer + Gear + Hairline Boost Bar */}
      <div className="hud-text-shadow absolute bottom-5 right-5 flex flex-col items-end sm:bottom-6 sm:right-7">
        <div className="flex items-baseline gap-2.5 leading-none">
          <span
            className="tabular-nums text-[56px] font-light tracking-[-0.03em] text-[#f5f5f7] sm:text-[68px]"
            data-testid="hud-speed"
          >
            {hud.speedKmh}
          </span>
          <div className="flex flex-col items-end gap-1 pb-1">
            <span className="tabular-nums flex h-6 w-6 items-center justify-center rounded-[6px] border border-white/25 bg-[rgba(14,14,18,0.58)] text-[13px] font-semibold text-[#ff9f0a]">
              {gearLabel}
            </span>
            <span className="text-[10px] font-semibold tracking-[0.14em] text-white/65">KM/H</span>
          </div>
        </div>

        {/* Hairline Boost Bar */}
        <div className="mt-2 h-[3px] w-36 overflow-hidden rounded-full bg-white/22 sm:w-44">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${boostPct}%`,
              backgroundColor: hud.boosting ? '#fff2cc' : '#ff9f0a',
            }}
          />
        </div>
      </div>

      {/* Minimal Touch Controls (coarse pointer / mobile only) */}
      {isTouch && (
        <div className="pointer-events-auto fixed inset-x-4 bottom-24 flex items-end justify-between">
          <div className="flex gap-3">
            <TouchBtn label="L" onChange={(p) => onTouchControl('left', p)} />
            <TouchBtn label="R" onChange={(p) => onTouchControl('right', p)} />
          </div>
          <div className="flex gap-3">
            <TouchBtn label="DRIFT" wide onChange={(p) => onTouchControl('drift', p)} />
            <TouchBtn label="NITRO" accent onChange={(p) => onTouchControl('boost', p)} />
            <TouchBtn label="GAS" onChange={(p) => onTouchControl('throttle', p)} />
          </div>
        </div>
      )}
    </div>
  );
}

function TouchBtn({
  label,
  wide,
  accent,
  onChange,
}: {
  label: string;
  wide?: boolean;
  accent?: boolean;
  onChange: (pressed: boolean) => void;
}) {
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        onChange(true);
      }}
      onPointerUp={() => onChange(false)}
      onPointerCancel={() => onChange(false)}
      onPointerLeave={() => onChange(false)}
      className={`spring-press flex h-12 items-center justify-center rounded-full border text-[11px] font-semibold tracking-[0.1em] ${
        wide ? 'w-16' : 'w-12'
      } ${
        accent
          ? 'border-[#ff9f0a]/60 bg-[#ff9f0a]/80 text-[#0a0a0c]'
          : 'border-white/20 bg-[rgba(14,14,18,0.68)] text-[#f5f5f7]'
      }`}
    >
      {label}
    </button>
  );
}
