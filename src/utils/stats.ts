import type { Chapter, FocusSession } from '../types/models';
import { getTodayDateKey } from '../db/seedData';

export function getDaysUntilExam(examDateStr: string, now = new Date()): number {
  const parts = examDateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return 0;
  }
  const [y, m, d] = parts;
  const target = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = target.getTime() - today.getTime();
  return Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
}

export function getShiftedDateKey(offsetDays: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  return getTodayDateKey(d);
}

export function computeSubjectMasteryPercent(
  chapters: Chapter[],
  subjectId: string,
): number {
  const list = chapters.filter((c) => c.subjectId === subjectId);
  if (list.length === 0) return 0;
  const score = list.reduce((sum, ch) => sum + ch.mastery, 0);
  return Math.round((score / (list.length * 3)) * 100);
}

export function getLastNDaysKeys(days: number, now = new Date()): string[] {
  const result: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    result.push(getTodayDateKey(d));
  }
  return result;
}

export function computeDailyStudySeries(
  sessions: FocusSession[],
  days = 7,
  now = new Date(),
): Array<{ dateKey: string; label: string; minutes: number }> {
  const keys = getLastNDaysKeys(days, now);
  const map = new Map<string, number>();
  for (const key of keys) map.set(key, 0);
  for (const s of sessions) {
    if (map.has(s.dateKey)) {
      map.set(s.dateKey, (map.get(s.dateKey) ?? 0) + s.durationMinutes);
    }
  }
  return keys.map((key) => ({
    dateKey: key,
    label: key.slice(5).replace('-', '/'),
    minutes: map.get(key) ?? 0,
  }));
}

export interface StudyStreakStats {
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  totalMinutes: number;
}

export function computeStudyStreak(
  sessions: FocusSession[],
  now = new Date(),
): StudyStreakStats {
  const byDay = new Map<string, number>();
  let totalMinutes = 0;

  for (const s of sessions) {
    if (s.durationMinutes <= 0) continue;
    totalMinutes += s.durationMinutes;
    byDay.set(s.dateKey, (byDay.get(s.dateKey) ?? 0) + s.durationMinutes);
  }

  const activeDateKeys = Array.from(byDay.keys()).sort();
  if (activeDateKeys.length === 0) {
    return { currentStreak: 0, longestStreak: 0, activeDays: 0, totalMinutes: 0 };
  }

  // Compute longest consecutive streak across all recorded active days
  let longestStreak = 1;
  let running = 1;
  const toUtcDayNumber = (dateKey: string): number => {
    const [y, m, d] = dateKey.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / (24 * 60 * 60 * 1000));
  };

  for (let i = 1; i < activeDateKeys.length; i++) {
    if (toUtcDayNumber(activeDateKeys[i]) - toUtcDayNumber(activeDateKeys[i - 1]) === 1) {
      running++;
      if (running > longestStreak) longestStreak = running;
    } else {
      running = 1;
    }
  }

  // Current streak counts consecutively backward starting from today (or yesterday if today not yet logged)
  const todayKey = getTodayDateKey(now);
  const yesterdayKey = getShiftedDateKey(-1, now);
  let anchorOffset = byDay.has(todayKey) ? 0 : byDay.has(yesterdayKey) ? -1 : null;
  let currentStreak = 0;
  while (anchorOffset !== null) {
    const key = getShiftedDateKey(anchorOffset, now);
    if (!byDay.has(key)) break;
    currentStreak++;
    anchorOffset--;
  }

  return {
    currentStreak,
    longestStreak,
    activeDays: activeDateKeys.length,
    totalMinutes,
  };
}

export interface HeatmapCell {
  dateKey: string;
  minutes: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function computeStudyHeatmap(
  sessions: FocusSession[],
  weeks = 12,
  now = new Date(),
): HeatmapCell[][] {
  const byDay = new Map<string, number>();
  for (const s of sessions) {
    if (s.durationMinutes > 0) {
      byDay.set(s.dateKey, (byDay.get(s.dateKey) ?? 0) + s.durationMinutes);
    }
  }

  // Align grid so columns are Mon..Sun (or Sun..Sat) ending on the current week's last slot
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const jsDay = today.getDay(); // 0=Sun..6=Sat -> convert to Monday-first 0..6
  const mondayBasedToday = (jsDay + 6) % 7;
  const totalDays = weeks * 7;
  const startOffset = -(totalDays - 1 - (6 - mondayBasedToday));

  const levelFor = (mins: number): 0 | 1 | 2 | 3 | 4 => {
    if (mins <= 0) return 0;
    if (mins < 45) return 1;
    if (mins < 120) return 2;
    if (mins < 240) return 3;
    return 4;
  };

  const columns: HeatmapCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatmapCell[] = [];
    for (let r = 0; r < 7; r++) {
      const offset = startOffset + w * 7 + r;
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
      const isFuture = d.getTime() > today.getTime();
      const dateKey = getTodayDateKey(d);
      const mins = isFuture ? -1 : (byDay.get(dateKey) ?? 0);
      col.push({
        dateKey,
        minutes: isFuture ? 0 : mins,
        level: isFuture ? 0 : levelFor(mins),
      });
    }
    columns.push(col);
  }
  return columns;
}

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return '0 分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h} 小时`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
