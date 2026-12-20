/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { OpenWorldEngine } from './engine/openWorldEngine';
import type { OpenHudSnapshot } from './game/openTypes';
import { OpenTitleOverlay } from './ui/OpenTitleOverlay';
import { OpenHud, type RoadPathData } from './ui/OpenHud';
import { GarageStrip } from './ui/GarageStrip';
import { WorldMapModal } from './ui/WorldMapModal';
import { EventFinishModal, OpenPauseModal } from './ui/OpenModals';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OpenWorldEngine | null>(null);
  const [hud, setHud] = useState<OpenHudSnapshot | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new OpenWorldEngine(el, (snap) => {
      setHud(snap);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const roadPaths = useMemo<RoadPathData[]>(() => {
    const engine = engineRef.current;
    if (!engine) return [];
    return engine.map.roads.map((road) => {
      const step = Math.max(1, Math.floor(road.samples.length / 80));
      const pts: string[] = [];
      for (let i = 0; i < road.samples.length; i += step) {
        const s = road.samples[i];
        const m = engine.map.toMapNormalized(s.x, s.z);
        pts.push(`${(m.x * 100).toFixed(2)},${(m.y * 100).toFixed(2)}`);
      }
      if (!road.closed && road.samples.length > 0 && (road.samples.length - 1) % step !== 0) {
        const last = road.samples[road.samples.length - 1];
        const m = engine.map.toMapNormalized(last.x, last.z);
        pts.push(`${(m.x * 100).toFixed(2)},${(m.y * 100).toFixed(2)}`);
      }
      const d = pts.length > 0 ? `M ${pts.join(' L ')}${road.closed ? ' Z' : ''}` : '';
      return { id: road.id, surface: road.surface, d };
    });
  }, [hud !== null]);

  const engine = engineRef.current;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0A0A0C]">
      {/* Isolated WebGL canvas host */}
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />

      {(!hud || hud.loadingProgress < 1) && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0A0A0C]">
          <span className="mb-4 text-[22px] font-semibold tracking-[0.22em] text-[#F5F5F7]">
            SOLARIS
          </span>
          <div className="h-[2px] w-48 overflow-hidden rounded-full bg-white/14">
            <div
              className="h-full rounded-full bg-[#FF9F0A] transition-[width] duration-200"
              style={{ width: `${Math.round((hud?.loadingProgress ?? 0.06) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {hud && hud.loadingProgress >= 1 && hud.mode === 'title' && (
        <OpenTitleOverlay
          onDrive={() => engine?.enterDriveMode(true)}
          onGarage={() => engine?.openGarageFromTitle()}
        />
      )}

      {hud && hud.loadingProgress >= 1 && hud.mode !== 'title' && (
        <OpenHud
          hud={hud}
          roadPaths={roadPaths}
          onToggleMap={() => engine?.toggleMap()}
          onToggleGarage={() => engine?.toggleGarage()}
          onCycleMood={() => engine?.cycleMood()}
          onCycleCamera={() => engine?.cycleCamera()}
          onToggleMute={() => engine?.toggleMute()}
          onTogglePause={() => engine?.togglePause()}
          onLaunchEvent={(id) => engine?.launchEvent(id)}
          onTouch={(key, pressed) => engine?.setTouch(key, pressed)}
        />
      )}

      {hud && hud.mode === 'playing' && hud.garageOpen && (
        <GarageStrip
          carId={hud.carId}
          paintIndex={hud.paintIndex}
          onSelectCar={(id) => engine?.selectCar(id)}
          onSelectPaint={(idx) => engine?.selectPaint(idx)}
          onClose={() => engine?.toggleGarage()}
        />
      )}

      {hud && hud.mode === 'playing' && hud.mapOpen && engine && (
        <WorldMapModal
          roadPaths={roadPaths}
          zones={engine.map.zones}
          events={engine.map.events}
          speedTraps={engine.map.speedTraps}
          records={hud.records}
          playerMapX={hud.playerMapX}
          playerMapY={hud.playerMapY}
          playerYaw={hud.playerYaw}
          toMap={(x, z) => engine.map.toMapNormalized(x, z)}
          onFastTravel={(z) => engine.fastTravelToZone(z)}
          onLaunchEvent={(id) => engine.launchEvent(id)}
          onClose={() => engine.toggleMap()}
        />
      )}

      {hud?.mode === 'paused' && (
        <OpenPauseModal
          hasActiveEvent={Boolean(hud.activeEvent)}
          onResume={() => engine?.togglePause()}
          onReset={() => {
            engine?.resetToNearestRoad();
            engine?.togglePause();
          }}
          onLeaveEvent={() => engine?.cancelEvent()}
          onMenu={() => engine?.returnToTitle()}
        />
      )}

      {hud?.mode === 'event_finish' && hud.finishSummary && (
        <EventFinishModal
          summary={hud.finishSummary}
          onRetry={() => engine?.retryActiveEvent()}
          onFreeRoam={() => engine?.cancelEvent()}
        />
      )}
    </div>
  );
}
