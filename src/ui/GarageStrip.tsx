import React from 'react';
import { X } from 'lucide-react';
import { CAR_ROSTER, getCarSpec, type CarClassId } from '../game/carRoster';

interface GarageStripProps {
  carId: CarClassId;
  paintIndex: number;
  onSelectCar: (id: CarClassId) => void;
  onSelectPaint: (index: number) => void;
  onClose: () => void;
}

export const GarageStrip: React.FC<GarageStripProps> = ({
  carId,
  paintIndex,
  onSelectCar,
  onSelectPaint,
  onClose,
}) => {
  const active = getCarSpec(carId);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-3 sm:bottom-5 sm:px-5">
      <div className="pointer-events-auto spring-panel flex w-full max-w-[920px] flex-col gap-3 rounded-[24px] border border-white/14 bg-[rgba(14,14,17,0.88)] p-4 text-[#F5F5F7]">
        {/* Top Row: Selected Car Stats + Factory Paint Swatches + Done */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-[17px] font-semibold tracking-[-0.02em]">
                {active.name}
              </span>
              <span className="text-[12px] font-medium text-white/50">
                {active.category}
              </span>
            </div>

            <div className="hidden items-center gap-3 sm:flex">
              <StatBar label="SPD" value={active.statSpeed} />
              <StatBar label="GRP" value={active.statGrip} />
              <StatBar label="DRF" value={active.statDrift} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] p-1">
              {active.paints.map((swatch, idx) => {
                const selected = idx === paintIndex;
                return (
                  <button
                    key={swatch.name}
                    type="button"
                    aria-label={swatch.name}
                    title={swatch.name}
                    onClick={() => onSelectPaint(idx)}
                    className={`spring-press h-6 w-6 rounded-full border transition-transform ${
                      selected
                        ? 'scale-105 border-[#FF9F0A] ring-2 ring-[#FF9F0A]/45'
                        : 'border-white/25 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>

            <button
              type="button"
              aria-label="Close garage"
              onClick={onClose}
              className="spring-press flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-white/80 hover:bg-white/14 hover:text-white"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Bottom Row: 6 Car Class Selector Strip (concentric radius 24 - 16 = 8, or pill track 14 with inner 10) */}
        <div className="grid grid-cols-3 gap-1.5 rounded-[14px] border border-white/10 bg-white/[0.03] p-1 sm:grid-cols-6">
          {CAR_ROSTER.map((spec) => {
            const isSelected = spec.id === carId;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => onSelectCar(spec.id)}
                className={`spring-press flex h-12 flex-col items-start justify-center rounded-[10px] px-3 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9F0A] ${
                  isSelected
                    ? 'bg-[#FF9F0A] text-[#111114]'
                    : 'text-[#F5F5F7] hover:bg-white/10'
                }`}
              >
                <span className="w-full truncate text-[12px] leading-tight font-semibold">
                  {spec.name}
                </span>
                <span
                  className={`text-[10px] leading-tight font-medium ${
                    isSelected ? 'text-[#111114]/70' : 'text-white/50'
                  }`}
                >
                  {spec.category}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const StatBar: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className="flex items-center gap-1.5">
    <span className="text-[10px] font-medium tracking-[0.05em] text-white/50">
      {label}
    </span>
    <div className="h-[3px] w-12 overflow-hidden rounded-full bg-white/14">
      <div
        className="h-full rounded-full bg-[#FF9F0A] transition-[width] duration-200"
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  </div>
);
