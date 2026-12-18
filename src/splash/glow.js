import { strokePath } from './paths.js';

export function inkGradient(ctx, bounds, colors) {
  const gradient = ctx.createLinearGradient(bounds.x, bounds.y + bounds.height * 0.65,
    bounds.x + bounds.width, bounds.y + bounds.height * 0.35);
  gradient.addColorStop(0, '#83a2ff');
  gradient.addColorStop(0.34, colors.light);
  gradient.addColorStop(0.69, colors.highlight);
  gradient.addColorStop(1, '#93acff');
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
  halo.addColorStop(0.065, colors.highlight);
  halo.addColorStop(0.17, colors.light + '96');
  halo.addColorStop(0.42, colors.brand + '40');
  halo.addColorStop(1, colors.brand + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  const star = new Path2D();
  star.moveTo(x - radius * 1.25, y);
  star.bezierCurveTo(x, y - 1, x - 1, y, x, y - radius * 0.6);
  star.bezierCurveTo(x + 1, y, x, y - 1, x + radius * 1.25, y);
  star.bezierCurveTo(x, y + 1, x + 1, y, x, y + radius * 0.6);
  star.bezierCurveTo(x - 1, y, x, y + 1, x - radius * 1.25, y);
  ctx.fillStyle = '#ffffff';
  ctx.fill(star);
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
    ctx.strokeStyle = colors.highlight;
    ctx.globalAlpha = baseAlpha * (0.13 + section * 0.15);
    ctx.lineWidth = width * (1.02 + section * 0.16);
    ctx.stroke(strokePath(stroke, from, to));
  }
  ctx.globalAlpha = baseAlpha;
  flare(ctx, head.x, head.y, width * 11, colors);
  ctx.restore();
}
