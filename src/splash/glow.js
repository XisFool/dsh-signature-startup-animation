import { strokePath } from './paths.js';

export function inkGradient(ctx, bounds, colors) {
  const gradient = ctx.createLinearGradient(bounds.x, bounds.y + bounds.height * 0.65,
    bounds.x + bounds.width, bounds.y + bounds.height * 0.35);
  gradient.addColorStop(0, colors.brand);
  gradient.addColorStop(0.58, colors.light);
  gradient.addColorStop(1, colors.highlight);
  return gradient;
}

export function glowStroke(ctx, path, width, color, config, scale, quality, options = {}) {
  const { glow, colors } = config;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  const opacity = ctx.globalAlpha;
  ctx.shadowColor = colors.brand;
  if (!options.skipLargeBlur && quality.glowLayers === 2 && glow.largeRadiusPx > 0) {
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
  const radius = width * 3.4;
  const halo = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, radius);
  halo.addColorStop(0, colors.highlight);
  halo.addColorStop(0.22, colors.highlight);
  halo.addColorStop(0.46, colors.light + 'a0');
  halo.addColorStop(1, colors.brand + '00');
  ctx.fillStyle = halo;
  ctx.fillRect(head.x - radius, head.y - radius, radius * 2, radius * 2);
  ctx.restore();
}
