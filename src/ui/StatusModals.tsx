import type { HudSnapshot } from '../game/types';
import { formatRaceTime } from '../game/raceRules';

interface PauseModalProps {
  onResume: () => void;
  onRetry: () => void;
  onMenu: () => void;
}

export function PauseModal({ onResume, onRetry, onMenu }: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-[rgba(8,8,12,0.56)] p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paused"
        className="spring-panel flex w-full max-w-[320px] flex-col gap-5 rounded-[24px] border border-white/12 bg-[rgba(18,18,22,0.92)] p-5 shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
      >
        <h2 className="text-center text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f7]">
          Paused
        </h2>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="spring-press flex h-11 w-full cursor-pointer items-center justify-center rounded-[14px] bg-[#ff9f0a] text-[14px] font-semibold tracking-[0.06em] text-[#0a0a0c] hover:bg-[#ffb340]"
          >
            RESUME
          </button>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRetry}
              className="spring-press flex h-11 cursor-pointer items-center justify-center rounded-[14px] border border-white/12 bg-white/6 text-[13px] font-medium tracking-[0.08em] text-[#f5f5f7] hover:bg-white/12"
            >
              RETRY
            </button>
            <button
              type="button"
              onClick={onMenu}
              className="spring-press flex h-11 cursor-pointer items-center justify-center rounded-[14px] border border-white/12 bg-white/6 text-[13px] font-medium tracking-[0.08em] text-[#f5f5f7] hover:bg-white/12"
            >
              MENU
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FinishModalProps {
  hud: HudSnapshot;
  onRetry: () => void;
  onMenu: () => void;
}

const ORDINALS = ['1ST', '2ND', '3RD', '4TH'];

export function FinishModal({ hud, onRetry, onMenu }: FinishModalProps) {
  const rank = ORDINALS[hud.finishPosition - 1] ?? `${hud.finishPosition}TH`;

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-[rgba(8,8,12,0.58)] p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Race Finished"
        className="spring-panel flex w-full max-w-[360px] flex-col gap-5 rounded-[24px] border border-white/12 bg-[rgba(18,18,22,0.92)] p-5 shadow-[0_24px_64px_rgba(0,0,0,0.55)]"
      >
        <div className="flex flex-col items-center gap-1 pt-1">
          <span className="text-[11px] font-semibold tracking-[0.18em] text-[#98989f]">FINISH</span>
          <span className="tabular-nums text-[48px] font-semibold leading-none tracking-[-0.03em] text-[#ff9f0a]">
            {rank}
          </span>
        </div>

        {/* Concentric inner metric tiles (R_outer 24 - p 20 -> 14px) */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="flex flex-col items-center gap-1 rounded-[14px] border border-white/8 bg-[#1f1f25] px-3 py-3">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-[#98989f]">TIME</span>
            <span className="tabular-nums text-[19px] font-medium text-[#f5f5f7]">
              {formatRaceTime(hud.totalRaceTimeMs)}
            </span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-[14px] border border-white/8 bg-[#1f1f25] px-3 py-3">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-[#98989f]">BEST LAP</span>
            <span className="tabular-nums text-[19px] font-medium text-[#f5f5f7]">
              {hud.bestLapMs !== null ? formatRaceTime(hud.bestLapMs) : '--:--.--'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onRetry}
            className="spring-press flex h-11 cursor-pointer items-center justify-center rounded-[14px] bg-[#ff9f0a] text-[13px] font-semibold tracking-[0.1em] text-[#0a0a0c] hover:bg-[#ffb340]"
          >
            RETRY
          </button>
          <button
            type="button"
            onClick={onMenu}
            className="spring-press flex h-11 cursor-pointer items-center justify-center rounded-[14px] border border-white/12 bg-white/6 text-[13px] font-medium tracking-[0.1em] text-[#f5f5f7] hover:bg-white/12"
          >
            MENU
          </button>
        </div>
      </div>
    </div>
  );
}
