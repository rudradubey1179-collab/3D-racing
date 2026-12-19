import React from 'react';
import { X, Navigation, Flag, Gauge } from 'lucide-react';
import type { EventMarker, SpeedTrapDef, ZoneId, ZoneTeleportSpot } from '../world/openWorldMap';
import type { PersonalRecords } from '../game/records';
import type { RoadPathData } from './OpenHud';
import { formatRaceTime } from '../game/raceRules';

interface WorldMapModalProps {
  roadPaths: RoadPathData[];
  zones: ZoneTeleportSpot[];
  events: EventMarker[];
  speedTraps: SpeedTrapDef[];
  records: PersonalRecords;
  playerMapX: number;
  playerMapY: number;
  playerYaw: number;
  toMap: (x: number, z: number) => { x: number; y: number };
  onFastTravel: (zoneId: ZoneId) => void;
  onLaunchEvent: (eventId: string) => void;
  onClose: () => void;
}

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  roadPaths,
  zones,
  events,
  speedTraps,
  records,
  playerMapX,
  playerMapY,
  playerYaw,
  toMap,
  onFastTravel,
  onLaunchEvent,
  onClose,
}) => {
  const headingDeg = 180 - (playerYaw * 180) / Math.PI;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(6,6,8,0.68)] p-4 sm:p-6">
      <div className="spring-panel flex h-full max-h-[680px] w-full max-w-[980px] flex-col overflow-hidden rounded-[28px] border border-white/14 bg-[rgba(14,14,17,0.96)] text-[#F5F5F7]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4">
          <span className="text-[16px] font-semibold tracking-[0.06em]">WORLD MAP</span>
          <button
            type="button"
            aria-label="Close map"
            onClick={onClose}
            className="spring-press flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/14"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 px-5 pb-5 md:grid-cols-[1fr_272px]">
          {/* Interactive Map Canvas */}
          <div className="relative min-h-[260px] overflow-hidden rounded-[20px] border border-white/10 bg-[#101318]">
            <svg viewBox="0 0 100 100" className="h-full w-full">
              {/* Road network */}
              {roadPaths.map((road) => (
                <path
                  key={road.id}
                  d={road.d}
                  fill="none"
                  stroke={
                    road.surface === 'dirt'
                      ? 'rgba(196,158,108,0.68)'
                      : 'rgba(245,245,247,0.52)'
                  }
                  strokeWidth={road.surface === 'dirt' ? '1.8' : '2.8'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={road.surface === 'dirt' ? '2.6 2' : undefined}
                />
              ))}

              {/* Speed Traps */}
              {speedTraps.map((st) => {
                const p = toMap(st.x, st.z);
                const best = records.bestSpeedTrapsKmh[st.id];
                return (
                  <g key={st.id} transform={`translate(${p.x * 100} ${p.y * 100})`}>
                    <circle r="2.2" fill="#32ADE6" stroke="#111114" strokeWidth="0.7" />
                    {best !== undefined && (
                      <text
                        y="-3.6"
                        textAnchor="middle"
                        fill="#32ADE6"
                        fontSize="2.7"
                        fontWeight="600"
                      >
                        {best}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Fast Travel Zone Pins */}
              {zones.map((z) => {
                const p = toMap(z.x, z.z);
                const shortLabel =
                  z.id === 'downtown'
                    ? 'HARBOR'
                    : z.id === 'highway'
                    ? 'COAST'
                    : z.id === 'canyon'
                    ? 'CANYON'
                    : 'TIMBER';
                const labelY =
                  z.id === 'downtown'
                    ? -6.5
                    : z.id === 'highway'
                    ? 7.2
                    : z.id === 'canyon'
                    ? -6.2
                    : -6.2;
                const labelX = z.id === 'highway' ? 1.5 : z.id === 'canyon' ? -3.2 : 0;
                return (
                  <g
                    key={z.id}
                    transform={`translate(${p.x * 100} ${p.y * 100})`}
                    onClick={() => onFastTravel(z.id)}
                    className="cursor-pointer"
                  >
                    <circle r="3.0" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.75)" strokeWidth="0.75" />
                    <g transform={`translate(${labelX} ${labelY})`}>
                      <rect
                        x="-9.5"
                        y="-2.8"
                        width="19"
                        height="4.4"
                        rx="2.2"
                        fill="rgba(14,14,17,0.88)"
                        stroke="rgba(255,255,255,0.16)"
                        strokeWidth="0.35"
                      />
                      <text
                        y="0.3"
                        textAnchor="middle"
                        fill="#F5F5F7"
                        fontSize="2.3"
                        fontWeight="600"
                        letterSpacing="0.06"
                      >
                        {shortLabel}
                      </text>
                    </g>
                  </g>
                );
              })}

              {/* Event Start Pins */}
              {events.map((ev) => {
                const p = toMap(ev.x, ev.z);
                return (
                  <g
                    key={ev.id}
                    transform={`translate(${p.x * 100} ${p.y * 100})`}
                    onClick={() => onLaunchEvent(ev.id)}
                    className="cursor-pointer"
                  >
                    <circle r="3.2" fill={ev.color} stroke="#111114" strokeWidth="0.9" />
                  </g>
                );
              })}

              {/* Player Marker */}
              <g
                transform={`translate(${playerMapX * 100} ${playerMapY * 100}) rotate(${headingDeg})`}
              >
                <polygon
                  points="0,-4.2 3,3.2 0,1.6 -3,3.2"
                  fill="#FF9F0A"
                  stroke="#111114"
                  strokeWidth="0.9"
                />
              </g>
            </svg>
          </div>

          {/* Side List: Fast Travel + Events + Speed Traps */}
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1">
            <div>
              <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-[0.08em] text-white/50">
                <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
                FAST TRAVEL
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {zones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => onFastTravel(z.id)}
                    className="spring-press flex h-10 items-center justify-center rounded-[12px] border border-white/10 bg-white/[0.04] px-2 text-[12px] font-medium text-[#F5F5F7] transition-colors hover:border-white/25 hover:bg-white/10"
                  >
                    {z.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-[0.08em] text-white/50">
                <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
                EVENTS
              </div>
              <div className="flex flex-col gap-1.5">
                {events.map((ev) => {
                  const bestTime = records.bestTimesMs[ev.id];
                  const isDrift = ev.type === 'drift';
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onLaunchEvent(ev.id)}
                      className="spring-press flex items-center justify-between rounded-[12px] border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left transition-colors hover:border-[#FF9F0A]/50 hover:bg-white/10"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: ev.color }}
                        />
                        <div className="flex flex-col leading-tight">
                          <span className="text-[13px] font-semibold">{ev.title}</span>
                          <span className="text-[10px] font-medium tracking-[0.05em] text-white/50 uppercase">
                            {ev.type}
                          </span>
                        </div>
                      </div>
                      <span className="text-[11px] font-medium tabular-nums text-white/60">
                        {isDrift
                          ? records.bestDriftScore > 0
                            ? records.bestDriftScore.toLocaleString()
                            : '—'
                          : bestTime !== undefined
                          ? formatRaceTime(bestTime)
                          : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold tracking-[0.08em] text-white/50">
                <Gauge className="h-3.5 w-3.5" strokeWidth={1.75} />
                SPEED TRAPS
              </div>
              <div className="flex flex-col overflow-hidden rounded-[12px] border border-white/10 bg-white/[0.03]">
                {speedTraps.map((st, i) => {
                  const best = records.bestSpeedTrapsKmh[st.id];
                  return (
                    <div
                      key={st.id}
                      className={`flex items-center justify-between px-3 py-2 text-[12px] ${
                        i < speedTraps.length - 1 ? 'border-b border-white/[0.07]' : ''
                      }`}
                    >
                      <span className="text-white/80">{st.name}</span>
                      <span className="font-semibold tabular-nums text-[#32ADE6]">
                        {best !== undefined ? `${best} KM/H` : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
