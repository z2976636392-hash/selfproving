import type { HeatmapCell } from './stats';
import { formatMinutes } from './stats';

export type PosterTheme = 'light' | 'dark';

export interface PosterPayload {
  theme: PosterTheme;
  dateLabel: string;
  schoolLine: string;
  examDate: string;
  daysLeft: number;
  todayFocusMinutes: number;
  dailyGoalMinutes: number;
  completedTasks: number;
  totalTasks: number;
  currentStreak: number;
  motto: string;
  heatmapCols: HeatmapCell[][];
}

const POSTER_COLORS = {
  light: {
    bg: '#F6F6F3',
    card: '#FFFFFF',
    border: 'rgba(24, 24, 27, 0.1)',
    text: '#18181B',
    muted: '#71717A',
    accent: '#0F4C81',
    track: '#E4E4E7',
    heat: ['#EAEAE5', '#CBDCEB', '#8FB7D9', '#4A84B5', '#0F4C81'],
  },
  dark: {
    bg: '#141413',
    card: '#1E1E1C',
    border: 'rgba(255, 255, 255, 0.12)',
    text: '#F3F2EE',
    muted: '#9A9890',
    accent: '#68A7DE',
    track: '#2E2E2B',
    heat: ['#262623', '#1E3A54', '#2C5A84', '#4682B8', '#68A7DE'],
  },
} as const;

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * Render an editorial study check-in poster on a 2x Retina HTML5 Canvas
 * and return its PNG data URL.
 */
export function generateCheckinPosterDataUrl(payload: PosterPayload): string {
  const width = 390;
  const height = 600;
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.scale(scale, scale);
  const c = POSTER_COLORS[payload.theme];

  // Background
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, width, height);

  // Outer editorial hairline frame
  ctx.strokeStyle = c.border;
  ctx.lineWidth = 1;
  drawRoundRect(ctx, 16, 16, width - 32, height - 32, 20);
  ctx.stroke();

  // Inner card surface
  ctx.fillStyle = c.card;
  drawRoundRect(ctx, 24, 24, width - 48, height - 48, 16);
  ctx.fill();
  ctx.strokeStyle = c.border;
  ctx.stroke();

  const padX = 44;
  const innerW = width - padX * 2;

  // Masthead Date & Brand
  ctx.fillStyle = c.muted;
  ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif';
  ctx.fillText(payload.dateLabel.toUpperCase(), padX, 58);

  ctx.textAlign = 'right';
  ctx.fillStyle = c.accent;
  ctx.fillText('SELFPROVING', width - padX, 58);
  ctx.textAlign = 'left';

  // Hairline divider
  ctx.strokeStyle = c.border;
  ctx.beginPath();
  ctx.moveTo(padX, 72);
  ctx.lineTo(width - padX, 72);
  ctx.stroke();

  // Big Serif Countdown
  ctx.fillStyle = c.text;
  ctx.font = '700 72px Georgia, "Times New Roman", serif';
  ctx.fillText(String(payload.daysLeft), padX, 154);

  ctx.fillStyle = c.accent;
  ctx.font = '700 11px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('DAYS LEFT', padX + 4, 178);

  ctx.fillStyle = c.muted;
  ctx.font = '500 11.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`${payload.schoolLine} · 初试 ${payload.examDate}`, padX, 202);

  // Metrics Card Section
  ctx.strokeStyle = c.border;
  ctx.beginPath();
  ctx.moveTo(padX, 224);
  ctx.lineTo(width - padX, 224);
  ctx.stroke();

  const goalPct = Math.min(
    100,
    Math.round((payload.todayFocusMinutes / Math.max(1, payload.dailyGoalMinutes)) * 100),
  );
  const taskPct =
    payload.totalTasks > 0
      ? Math.round((payload.completedTasks / payload.totalTasks) * 100)
      : 0;

  // Column 1: Focus
  ctx.fillStyle = c.muted;
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('今日专注投入', padX, 252);
  ctx.fillStyle = c.text;
  ctx.font = '700 24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(formatMinutes(payload.todayFocusMinutes), padX, 282);
  ctx.fillStyle = c.muted;
  ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`目标达成 ${goalPct}%`, padX, 302);

  // Column 2: Tasks
  const col2X = padX + innerW * 0.54;
  ctx.fillStyle = c.muted;
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('今日任务清单', col2X, 252);
  ctx.fillStyle = c.text;
  ctx.font = '700 24px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(`${payload.completedTasks}/${payload.totalTasks}`, col2X, 282);
  ctx.fillStyle = c.muted;
  ctx.font = '500 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText(
    payload.totalTasks > 0 ? `完成率 ${taskPct}%` : '今日暂无待办',
    col2X,
    302,
  );

  // Progress bar
  ctx.fillStyle = c.track;
  drawRoundRect(ctx, padX, 320, innerW, 5, 2.5);
  ctx.fill();
  if (goalPct > 0) {
    ctx.fillStyle = c.accent;
    drawRoundRect(ctx, padX, 320, Math.max(6, (innerW * goalPct) / 100), 5, 2.5);
    ctx.fill();
  }

  // 12-Week Mini Heatmap
  ctx.fillStyle = c.muted;
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('12 周专注热力轨迹', padX, 358);

  ctx.textAlign = 'right';
  ctx.fillStyle = c.text;
  ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(`连续 ${payload.currentStreak} 天`, width - padX, 358);
  ctx.textAlign = 'left';

  const cols = payload.heatmapCols.slice(-12);
  const cellGap = 4;
  const colCount = Math.max(12, cols.length);
  const cellSize = (innerW - cellGap * (colCount - 1)) / colCount;
  const heatStartY = 372;

  for (let w = 0; w < cols.length; w++) {
    const col = cols[w];
    for (let d = 0; d < col.length; d++) {
      const cell = col[d];
      const x = padX + w * (cellSize + cellGap);
      const y = heatStartY + d * (cellSize + cellGap);
      ctx.fillStyle = c.heat[cell.level];
      drawRoundRect(ctx, x, y, cellSize, cellSize, 3);
      ctx.fill();
    }
  }

  // Footer motto & signature
  const footerY = 528;
  ctx.strokeStyle = c.border;
  ctx.beginPath();
  ctx.moveTo(padX, footerY - 22);
  ctx.lineTo(width - padX, footerY - 22);
  ctx.stroke();

  if (payload.motto) {
    ctx.fillStyle = c.muted;
    ctx.font = 'italic 11.5px Georgia, "Songti SC", serif';
    const mottoText =
      payload.motto.length > 26 ? `${payload.motto.slice(0, 26)}…` : payload.motto;
    ctx.fillText(mottoText, padX, footerY);
  }

  ctx.fillStyle = c.muted;
  ctx.font = '600 9.5px -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('selfproving · offline-first study journal', padX, footerY + 24);

  return canvas.toDataURL('image/png');
}
