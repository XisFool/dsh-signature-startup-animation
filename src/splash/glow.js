import { strokePath } from './paths.js';

export function inkGradient(ctx, bounds, colors) {
  const gradient = ctx.createLinearGradient(bounds.x, bounds.y + bounds.height * 0.65,
    bounds.x + bounds.width, bounds.y + bounds.height * 0.35);
  gradient.addColorStop(0, '#7295ff');
  gradient.addColorStop(0.32, colors.light);
  gradient.addColorStop(0.68, colors.highlight);
  gradient.addColorStop(1, '#9ab4ff');
  return gradient;
}

export function glowStroke(ctx, path, width, color, config, scale, quality) {
  const { glow, colors } = config;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  const opacity = ctx.globalAlpha;
  ctx.shadowColor = colors.brand;
  if (quality.glowLayers === 2 && glow.largeRadiusPx > 0) {
    ctx.globalAlpha = opacity * glow.largeOpacity;
    ctx.shadowBlur = glow.largeRadiusPx * scale;
    ctx.stroke(path);
  }
  if (quality.glowLayers > 0 && glow.smallRadiusPx > 0) {
    ctx.globalAlpha = opacity * glow.smallOpacity;
    ctx.shadowBlur = glow.smallRadiusPx * scale;
    ctx.stroke(path);
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = opacity;
  ctx.stroke(path);
  ctx.restore();
}

export function flare(ctx, x, y, radius, colors) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
  halo.addColorStop(0, '#ffffff');
  halo.addColorStop(0.055, colors.highlight);
  halo.addColorStop(0.14, colors.light + 'a8');
  halo.addColorStop(0.32, colors.brand + '44');
  halo.addColorStop(0.62, colors.brand + '12');
  halo.addColorStop(1, colors.brand + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  const w = Math.max(0.55, radius * 0.032);
  const rx = radius * 1.28;
  const ry = radius * 0.62;
  const star = new Path2D();
  star.moveTo(x - rx, y);
  star.bezierCurveTo(x - w, y - w * 0.35, x - w * 0.35, y - w, x, y - ry);
  star.bezierCurveTo(x + w * 0.35, y - w, x + w, y - w * 0.35, x + rx, y);
  star.bezierCurveTo(x + w, y + w * 0.35, x + w * 0.35, y + w, x, y + ry);
  star.bezierCurveTo(x - w * 0.35, y + w, x - w, y + w * 0.35, x - rx, y);
  ctx.fillStyle = '#f8fdff';
  ctx.fill(star);
  // Subtle diagonal diffraction cross for crisp optical starlight.
  const d = radius * 0.24;
  const dw = Math.max(0.35, radius * 0.018);
  const spark = new Path2D();
  spark.moveTo(x - d, y - d);
  spark.bezierCurveTo(x, y - dw, x - dw, y, x + d, y - d);
  spark.bezierCurveTo(x + dw, y, x, y - dw, x + d, y + d);
  spark.bezierCurveTo(x, y + dw, x + dw, y, x - d, y + d);
  spark.bezierCurveTo(x - dw, y, x, y + dw, x - d, y - d);
  ctx.save();
  ctx.globalAlpha *= 0.28;
  ctx.fillStyle = colors.highlight;
  ctx.fill(spark);
  ctx.restore();
}

export function drawTip(ctx, ink, width, colors) {
  if (!ink.head) return;
  const { head, stroke, index } = ink;
  ctx.save();
  ctx.lineCap = 'round';
  const trail = (stroke.points.length - 1) * 0.06;
  const baseAlpha = ctx.globalAlpha;
  for (let section = 0; section < 5; section += 1) {
    const from = Math.max(0, index - trail * (5 - section) / 5);
    const to = Math.max(0, index - trail * (4 - section) / 5);
    if (from === to) continue;
    const t = section / 4;
    ctx.strokeStyle = section >= 3 ? colors.highlight : colors.light;
    ctx.globalAlpha = baseAlpha * (0.09 + t ** 1.35 * 0.56);
    ctx.lineWidth = width * (1.0 + section * 0.14);
    ctx.stroke(strokePath(stroke, from, to));
  }
  ctx.globalAlpha = baseAlpha;
  flare(ctx, head.x, head.y, width * 9.6, colors);
  ctx.restore();
}
