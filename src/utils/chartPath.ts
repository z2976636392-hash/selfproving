export interface ChartPoint {
  x: number;
  y: number;
}

function fmt(n: number): string {
  return Number.isFinite(n) ? Number(n.toFixed(2)).toString() : '0';
}

/**
 * Generate a smooth cubic Bezier SVG path through the given points
 * using Catmull-Rom spline conversion with tension = 0.5.
 */
export function buildSmoothBezierPath(points: ChartPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  }

  let path = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    path += ` C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p2.x)} ${fmt(p2.y)}`;
  }
  return path;
}

/**
 * Generate a closed SVG area path under the smooth cubic Bezier curve down to baselineY.
 */
export function buildSmoothAreaPath(points: ChartPoint[], baselineY: number): string {
  if (points.length < 2) return '';
  const linePath = buildSmoothBezierPath(points);
  const last = points[points.length - 1];
  const first = points[0];
  return `${linePath} L ${fmt(last.x)} ${fmt(baselineY)} L ${fmt(first.x)} ${fmt(baselineY)} Z`;
}
