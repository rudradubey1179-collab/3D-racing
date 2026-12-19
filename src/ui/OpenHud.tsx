import React from 'react';
import {
  Map as MapIcon,
  Car,
  Sun,
  Sunset,
  Moon,
  Volume2,
  VolumeX,
  Pause,
  Camera,
} from 'lucide-react';
import type { OpenHudSnapshot } from '../game/openTypes';
import type { OpenInputState } from '../game/openPhysics';
import { formatRaceTime } from '../game/raceRules';

export interface RoadPathData {
  id: string;
  surface: 'asphalt' | 'dirt';
  d: string;
}

interface OpenHudProps {
  hud: OpenHudSnapshot;
  roadPaths: RoadPathData[];
  onToggleMap: () => void;
  onToggleGarage: () => void;
  onCycleMood: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onLaunchEvent: (eventId: string) => void;
  onTouch: (key: keyof OpenInputState, pressed: boolean) => void;
}

const isCoarsePointer = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(pointer: coarse)').matches;

export const OpenHud: React.FC<OpenHudProps> = ({
  hud,
  roadPaths,
  onToggleMap,
  onToggleGarage,
  onCycleMood,
  onCycleCamera,
  onToggleMute,
  onTogglePause,
  onLaunchEvent,
  onTouch,
}) => {
  const showTouch = isCoarsePointer();
  const MoodIcon = hud.mood === 'day' ? Sun : hud.mood === 'dusk' ? Sunset : Moon;
  const headingDeg = 180 - (hud.playerYaw * 180) / Math.PI;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 select-none">
      {/* Top-Left: Contextual Race / Drift / Zone Readout */}
      <div className="absolute top-4 left-4 flex flex-col gap-2 sm:top-5 sm:left-5">
        {hud.activeEvent && (
          <div className="flex items-center gap-3 rounded-[16px] border border-white/12 bg-[rgba(14,14,17,0.78)] px-4 py-2.5 text-[#F5F5F7]">
            {hud.activeEvent.totalCars > 1 && (
              <div className="flex items-baseline gap-1 tabular-nums">
                <span className="text-[22px] leading-none font-bold text-[#FF9F0A]">
                  {hud.activeEvent.position}
                </span>
                <span className="text-[12px] font-medium text-white/55">
                  /{hud.activeEvent.totalCars}
                </span>
              </div>
            )}
            <div className="flex flex-col leading-tight">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-white/60 uppercase">
                {hud.activeEvent.title}
              </span>
              {hud.activeEvent.totalLaps > 1 && (
                <span className="text-[13px] font-semibold tabular-nums text-[#F5F5F7]">
                  LAP {hud.activeEvent.lap}/{hud.activeEvent.totalLaps}
                </span>
              )}
            </div>
          </div>
        )}

        {!hud.activeEvent && hud.zoneBanner && (
          <div className="spring-panel rounded-full border border-white/12 bg-[rgba(14,14,17,0.72)] px-4 py-1.5 text-[12px] font-semibold tracking-[0.12em] text-[#F5F5F7]">
            {hud.zoneBanner}
          </div>
        )}

        {hud.driftActive && hud.driftScore > 0 && (
          <div className="flex items-baseline gap-2 rounded-[14px] border border-[#FF9F0A]/35 bg-[rgba(14,14,17,0.78)] px-3.5 py-2 tabular-nums">
            <span className="text-[20px] leading-none font-bold text-[#F5F5F7]">
              {hud.driftScore.toLocaleString()}
            </span>
            <span className="text-[13px] font-semibold text-[#FF9F0A]">
              x{hud.driftMult.toFixed(1)}
            </span>
          </div>
        )}
      </div>

      {/* Top-Right: Event Timer + Minimal Icon Controls */}
      <div className="absolute top-4 right-4 flex items-center gap-2 sm:top-5 sm:right-5">
        {hud.activeEvent && (
          <div className="mr-1 rounded-full border border-white/12 bg-[rgba(14,14,17,0.78)] px-3.5 py-1.5 text-[14px] font-semibold tabular-nums text-[#F5F5F7]">
            {formatRaceTime(hud.activeEvent.elapsedMs)}
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-white/12 bg-[rgba(14,14,17,0.78)] p-1">
          <HudIconButton label="Map" active={hud.mapOpen} onClick={onToggleMap}>
            <MapIcon className="h-4 w-4" strokeWidth={1.75} />
          </HudIconButton>
          <HudIconButton label="Cars" active={hud.garageOpen} onClick={onToggleGarage}>
            <Car className="h-4 w-4" strokeWidth={1.75} />
          </HudIconButton>
          <HudIconButton label="Camera" active={hud.cameraMode === 'photo'} onClick={onCycleCamera}>
            <Camera className="h-4 w-4" strokeWidth={1.75} />
          </HudIconButton>
          <HudIconButton label="Lighting" onClick={onCycleMood}>
            <MoodIcon className="h-4 w-4" strokeWidth={1.75} />
          </HudIconButton>
          <HudIconButton label="Audio" onClick={onToggleMute}>
            {hud.muted ? (
              <VolumeX className="h-4 w-4 text-white/55" strokeWidth={1.75} />
            ) : (
              <Volume2 className="h-4 w-4" strokeWidth={1.75} />
            )}
          </HudIconButton>
          <HudIconButton label="Pause" onClick={onTogglePause}>
            <Pause className="h-4 w-4" strokeWidth={1.75} />
          </HudIconButton>
        </div>
      </div>

      {/* Center: Countdown / Transient Flash Cues */}
      <div className="pointer-events-none absolute inset-x-0 top-[22%] flex flex-col items-center gap-2">
        {hud.activeEvent?.countdownValue !== null &&
          hud.activeEvent?.countdownValue !== undefined && (
            <div className="text-[72px] leading-none font-bold tabular-nums text-[#F5F5F7] hud-text-shadow">
              {hud.activeEvent.countdownValue}
            </div>
          )}

        {hud.cueText && !hud.garageOpen && !hud.mapOpen && (
          <div className="rounded-full border border-[#FF9F0A]/40 bg-[rgba(14,14,17,0.82)] px-4 py-1 text-[12px] font-semibold tracking-[0.1em] text-[#FF9F0A] tabular-nums">
            {hud.cueText}
          </div>
        )}
      </div>

      {/* Bottom-Center: Nearby Event Trigger or Auto-Fading Hint */}
      {!hud.garageOpen && !hud.mapOpen && (
        <div className="absolute inset-x-0 bottom-5 flex flex-col items-center gap-2">
          {hud.nearbyEvent && !hud.activeEvent && (
            <button
              type="button"
              onClick={() => onLaunchEvent(hud.nearbyEvent!.id)}
              className="pointer-events-auto spring-press flex h-10 items-center gap-2 rounded-full border border-[#FF9F0A]/45 bg-[rgba(14,14,17,0.86)] px-5 text-[13px] font-semibold tracking-[0.04em] text-[#F5F5F7] transition-colors hover:bg-[rgba(28,28,34,0.92)]"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#FF9F0A] text-[11px] font-bold text-[#111114]">
                E
              </span>
              {hud.nearbyEvent.title}
            </button>
          )}

          {hud.showControlsHint && !hud.nearbyEvent && (
            <div className="hidden items-center gap-4 rounded-full border border-white/10 bg-[rgba(14,14,17,0.68)] px-4 py-1.5 text-[11px] font-medium tracking-[0.05em] text-white/75 sm:flex">
              <span>WASD</span>
              <span>SPACE DRIFT</span>
              <span>SHIFT BOOST</span>
              <span>C CAM</span>
              <span>R RESET</span>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Left: Minimal Circular/Rounded Minimap (hidden when Garage open) */}
      {!hud.garageOpen && !hud.mapOpen && (
        <button
          type="button"
          onClick={onToggleMap}
          aria-label="Open map"
          className="pointer-events-auto spring-press absolute bottom-4 left-4 h-[112px] w-[112px] overflow-hidden rounded-[22px] border border-white/14 bg-[rgba(14,14,17,0.78)] p-1.5 transition-colors hover:border-white/28 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A] sm:bottom-5 sm:left-5 sm:h-[128px] sm:w-[128px]"
        >
          <svg viewBox="0 0 100 100" className="h-full w-full">
            <g>
              {roadPaths.map((road) => (
                <path
                  key={road.id}
                  d={road.d}
                  fill="none"
                  stroke={road.surface === 'dirt' ? 'rgba(182,150,112,0.55)' : 'rgba(245,245,247,0.38)'}
                  strokeWidth={road.surface === 'dirt' ? '2.2' : '3.2'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={road.surface === 'dirt' ? '3 2.2' : undefined}
                />
              ))}

              {hud.entities.map((ent) => {
                if (ent.kind === 'player') return null;
                const r = ent.kind === 'event' ? 2.8 : ent.kind === 'trap' ? 2.0 : ent.kind === 'rival' ? 2.1 : 1.3;
                return (
                  <circle
                    key={ent.id}
                    cx={ent.x * 100}
                    cy={ent.y * 100}
                    r={r}
                    fill={ent.color}
                  />
                );
              })}

              {/* Player directional marker */}
              <g
                transform={`translate(${hud.playerMapX * 100} ${hud.playerMapY * 100}) rotate(${headingDeg})`}
              >
                <polygon
                  points="0,-5.2 3.8,3.8 0,1.9 -3.8,3.8"
                  fill="#FF9F0A"
                  stroke="#111114"
                  strokeWidth="0.9"
                />
              </g>
            </g>
          </svg>
        </button>
      )}

      {/* Bottom-Right: Clean Speed, Gear & Hairline Boost Bar */}
      {!hud.garageOpen && !hud.mapOpen && (
        <div className="absolute right-4 bottom-4 flex min-w-[116px] flex-col items-end rounded-[22px] border border-white/14 bg-[rgba(14,14,17,0.78)] px-4 py-3 sm:right-5 sm:bottom-5 sm:min-w-[134px]">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-[36px] leading-none font-bold tracking-[-0.03em] text-[#F5F5F7] sm:text-[42px]">
              {hud.speedKmh}
            </span>
            <div className="flex flex-col items-end leading-none">
              <span className="text-[12px] font-bold text-[#FF9F0A]">
                {hud.gear === 0 ? 'R' : hud.gear}
              </span>
              <span className="mt-0.5 text-[10px] font-medium tracking-[0.06em] text-white/50">
                KM/H
              </span>
            </div>
          </div>

          <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/14">
            <div
              className="h-full rounded-full bg-[#FF9F0A] transition-[width] duration-75"
              style={{
                width: `${Math.round(Math.max(0, Math.min(1, hud.boost)) * 100)}%`,
                opacity: hud.boosting ? 1 : 0.85,
              }}
            />
          </div>
        </div>
      )}

      {/* Minimal Touch Controls (Coarse pointer devices only) */}
      {showTouch && !hud.garageOpen && !hud.mapOpen && (
        <div className="pointer-events-none fixed inset-x-4 bottom-[132px] flex items-end justify-between">
          <div className="pointer-events-auto flex gap-2">
            <TouchPad label="◀" onDown={() => onTouch('left', true)} onUp={() => onTouch('left', false)} />
            <TouchPad label="▶" onDown={() => onTouch('right', true)} onUp={() => onTouch('right', false)} />
          </div>
          <div className="pointer-events-auto flex gap-2">
            <TouchPad label="DRF" onDown={() => onTouch('drift', true)} onUp={() => onTouch('drift', false)} />
            <TouchPad label="BST" accent onDown={() => onTouch('boost', true)} onUp={() => onTouch('boost', false)} />
            <TouchPad label="BRK" onDown={() => onTouch('brake', true)} onUp={() => onTouch('brake', false)} />
            <TouchPad label="GAS" accent onDown={() => onTouch('throttle', true)} onUp={() => onTouch('throttle', false)} />
          </div>
        </div>
      )}
    </div>
  );
};

const HudIconButton: React.FC<{
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, active, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={`spring-press flex h-9 w-9 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A] ${
      active
        ? 'bg-[#FF9F0A] text-[#111114]'
        : 'text-[#F5F5F7] hover:bg-white/12'
    }`}
  >
    {children}
  </button>
);

const TouchPad: React.FC<{
  label: string;
  accent?: boolean;
  onDown: () => void;
  onUp: () => void;
}> = ({ label, accent, onDown, onUp }) => (
  <button
    type="button"
    onPointerDown={(e) => {
      e.preventDefault();
      onDown();
    }}
    onPointerUp={onUp}
    onPointerCancel={onUp}
    onPointerLeave={onUp}
    className={`flex h-12 min-w-[48px] items-center justify-center rounded-full border px-3 text-[11px] font-semibold tracking-[0.06em] ${
      accent
        ? 'border-[#FF9F0A]/60 bg-[rgba(255,159,10,0.22)] text-[#FF9F0A]'
        : 'border-white/16 bg-[rgba(14,14,17,0.72)] text-[#F5F5F7]'
    }`}
  >
    {label}
  </button>
);
