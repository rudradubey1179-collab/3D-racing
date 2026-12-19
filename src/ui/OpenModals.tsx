import React from 'react';
import { formatRaceTime } from '../game/raceRules';
import type { OpenHudSnapshot } from '../game/openTypes';

interface PauseModalProps {
  hasActiveEvent: boolean;
  onResume: () => void;
  onReset: () => void;
  onLeaveEvent: () => void;
  onMenu: () => void;
}

export const OpenPauseModal: React.FC<PauseModalProps> = ({
  hasActiveEvent,
  onResume,
  onReset,
  onLeaveEvent,
  onMenu,
}) => (
  <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(6,6,8,0.64)] p-4">
    <div className="spring-panel flex w-full max-w-[300px] flex-col gap-3 rounded-[24px] border border-white/14 bg-[rgba(14,14,17,0.96)] p-5 text-[#F5F5F7]">
      <div className="mb-1 text-center text-[18px] font-semibold tracking-[0.06em]">
        PAUSED
      </div>

      <button
        type="button"
        onClick={onResume}
        className="spring-press flex h-11 items-center justify-center rounded-full bg-[#FF9F0A] text-[14px] font-semibold text-[#111114] hover:bg-[#ffb033]"
      >
        RESUME
      </button>
      <button
        type="button"
        onClick={onReset}
        className="spring-press flex h-11 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-[14px] font-medium hover:bg-white/12"
      >
        RESET
      </button>
      {hasActiveEvent && (
        <button
          type="button"
          onClick={onLeaveEvent}
          className="spring-press flex h-11 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-[14px] font-medium hover:bg-white/12"
        >
          FREE ROAM
        </button>
      )}
      <button
        type="button"
        onClick={onMenu}
        className="spring-press flex h-11 items-center justify-center rounded-full text-[13px] font-medium text-white/60 hover:bg-white/[0.06] hover:text-white"
      >
        MENU
      </button>
    </div>
  </div>
);

interface FinishModalProps {
  summary: NonNullable<OpenHudSnapshot['finishSummary']>;
  onRetry: () => void;
  onFreeRoam: () => void;
}

export const EventFinishModal: React.FC<FinishModalProps> = ({
  summary,
  onRetry,
  onFreeRoam,
}) => (
  <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(6,6,8,0.68)] p-4">
    <div className="spring-panel flex w-full max-w-[340px] flex-col items-center gap-4 rounded-[24px] border border-white/14 bg-[rgba(14,14,17,0.96)] p-6 text-[#F5F5F7]">
      <div className="flex flex-col items-center gap-1">
        <span className="text-[11px] font-semibold tracking-[0.1em] text-white/55 uppercase">
          {summary.title}
        </span>
        {summary.position !== null ? (
          <div className="text-[48px] leading-none font-bold tabular-nums text-[#FF9F0A]">
            P{summary.position}
          </div>
        ) : (
          <div className="text-[32px] leading-none font-bold tracking-[0.04em] text-[#FF9F0A]">
            FINISH
          </div>
        )}
      </div>

      <div className="flex w-full items-center justify-between rounded-[14px] border border-white/10 bg-white/[0.04] px-4 py-3 text-[14px]">
        <span className="text-white/60">TIME</span>
        <span className="font-semibold tabular-nums">
          {formatRaceTime(summary.timeMs)}
        </span>
      </div>

      {summary.isNewBest && (
        <div className="rounded-full border border-[#FF9F0A]/40 bg-[#FF9F0A]/12 px-3 py-1 text-[11px] font-semibold tracking-[0.08em] text-[#FF9F0A]">
          NEW BEST
        </div>
      )}

      <div className="mt-1 flex w-full flex-col gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="spring-press flex h-11 items-center justify-center rounded-full bg-[#FF9F0A] text-[14px] font-semibold text-[#111114] hover:bg-[#ffb033]"
        >
          RETRY
        </button>
        <button
          type="button"
          onClick={onFreeRoam}
          className="spring-press flex h-11 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-[14px] font-medium hover:bg-white/12"
        >
          FREE ROAM
        </button>
      </div>
    </div>
  </div>
);
