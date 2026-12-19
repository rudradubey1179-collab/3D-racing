const STORAGE_KEY = 'solaris_openworld_records_v1';

export interface PersonalRecords {
  bestTimesMs: Record<string, number>; // keyed by eventId (circuit, sprint, touge)
  bestDriftScore: number;
  bestSpeedTrapsKmh: Record<string, number>; // keyed by trapId
}

export function createEmptyRecords(): PersonalRecords {
  return {
    bestTimesMs: {},
    bestDriftScore: 0,
    bestSpeedTrapsKmh: {},
  };
}

export function loadRecords(): PersonalRecords {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createEmptyRecords();
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyRecords();
    const parsed = JSON.parse(raw) as Partial<PersonalRecords>;
    return {
      bestTimesMs: parsed.bestTimesMs && typeof parsed.bestTimesMs === 'object' ? parsed.bestTimesMs : {},
      bestDriftScore: typeof parsed.bestDriftScore === 'number' ? parsed.bestDriftScore : 0,
      bestSpeedTrapsKmh:
        parsed.bestSpeedTrapsKmh && typeof parsed.bestSpeedTrapsKmh === 'object'
          ? parsed.bestSpeedTrapsKmh
          : {},
    };
  } catch {
    return createEmptyRecords();
  }
}

export function saveRecords(records: PersonalRecords): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export function recordEventTime(records: PersonalRecords, eventId: string, timeMs: number): boolean {
  const prev = records.bestTimesMs[eventId];
  if (prev === undefined || timeMs < prev) {
    records.bestTimesMs[eventId] = Math.round(timeMs);
    saveRecords(records);
    return true;
  }
  return false;
}

export function recordDriftScore(records: PersonalRecords, score: number): boolean {
  if (score > records.bestDriftScore) {
    records.bestDriftScore = Math.round(score);
    saveRecords(records);
    return true;
  }
  return false;
}

export function recordSpeedTrap(records: PersonalRecords, trapId: string, kmh: number): boolean {
  const prev = records.bestSpeedTrapsKmh[trapId];
  if (prev === undefined || kmh > prev) {
    records.bestSpeedTrapsKmh[trapId] = Math.round(kmh);
    saveRecords(records);
    return true;
  }
  return false;
}
