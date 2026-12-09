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

export function formatMinutes(minutes: number): string {
  if (minutes <= 0) return '0 分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h} 小时`;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
