const STORAGE_KEY = "habits-stats";

export interface HabitsStats {
  breaks: number;
  skips: number;
  snoozes: number;
  snoozeSeconds: number;
}

const DEFAULT_STATS: HabitsStats = {
  breaks: 0,
  skips: 0,
  snoozes: 0,
  snoozeSeconds: 0,
};

function nonNegativeInt(value: unknown): number {
  return Number.isFinite(value) ? Math.max(0, value as number) : 0;
}

export function loadStats(): HabitsStats {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATS };
    const parsed = JSON.parse(raw) as Partial<HabitsStats>;
    return {
      breaks: nonNegativeInt(parsed.breaks),
      skips: nonNegativeInt(parsed.skips),
      snoozes: nonNegativeInt(parsed.snoozes),
      snoozeSeconds: nonNegativeInt(parsed.snoozeSeconds),
    };
  } catch {
    return { ...DEFAULT_STATS };
  }
}

export function formatSnoozeDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours} hr ${minutes} min ${seconds} sec`;
  }
  return `${minutes} min ${seconds} sec`;
}

function saveStats(stats: HabitsStats) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
}

export function recordBreak(): HabitsStats {
  const stats = loadStats();
  const next = { ...stats, breaks: stats.breaks + 1 };
  saveStats(next);
  return next;
}

export function recordSkipBreak(): HabitsStats {
  const stats = loadStats();
  const next = {
    ...stats,
    breaks: Math.max(0, stats.breaks - 1),
    skips: stats.skips + 1,
  };
  saveStats(next);
  return next;
}

export function recordSnooze(seconds: number): HabitsStats {
  const added = Math.max(0, Math.floor(seconds));
  const stats = loadStats();
  const next = {
    ...stats,
    snoozes: stats.snoozes + 1,
    snoozeSeconds: stats.snoozeSeconds + added,
  };
  saveStats(next);
  return next;
}
