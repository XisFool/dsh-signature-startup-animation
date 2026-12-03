import { createInk, locate, sampleStroke, strokePath } from './paths.js';
import { drawTip, glowStroke } from './glow.js';
import { mix, smooth } from './timeline.js';

const BASE_OUTLINE_ALPHA = 0.58;
const OUTLINE_END_ALPHA = 0.78;

export function createWhale(_document, artwork, config) {
  const location = locate(artwork, config.logicalSize, 0.205);
  const { bounds } = location;
  const contours = artwork.paths[0].match(/M[^M]+/g);
  if (contours?.length !== 4) throw new Error('Unexpected official whale contours');
  // The third subpath is the eye in the unmodified official SVG.
  const paths = contours.map(d => sampleStroke(d, location));
  const strokes = paths.filter((_, index) => index !== 2);
  const eye = strokePath(paths[2]);
  const ink = createInk(strokes, 0.012);
  const fill = new Path2D();
  fill.addPath(new Path2D(artwork.paths[0]),
    new DOMMatrix([location.scale, 0, 0, location.scale, location.x, location.y]));
  const { colors } = config;
  const width = 3.7;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const reach = Math.hypot(bounds.width, bounds.height) * 0.63;

  function drawBaseOutline(ctx, alpha) {
    if (alpha <= 0.001) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = width;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = colors.light;
    ctx.globalAlpha = alpha;
    ctx.stroke(ink.whole);
    ctx.restore();
  }

  return {
    strokes,
    bounds,
    baseOutlineAlpha: BASE_OUTLINE_ALPHA,
    baseOutline: drawBaseOutline,
    outline(ctx, progress, _scale, _quality) {
      const baseAlpha = mix(BASE_OUTLINE_ALPHA, OUTLINE_END_ALPHA, smooth(progress));
      drawBaseOutline(ctx, baseAlpha);
      const env = smooth(progress / 0.08) * smooth((1 - progress) / 0.12);
      if (env <= 0.001) return;
      const cursor = ink.cursorAt(progress);
      if (!cursor.head) return;
      const { stroke, index } = cursor;
      const span = Math.max(8, (stroke.points.length - 1) * 0.14);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let section = 0; section < 6; section += 1) {
        const from = Math.max(0, index - span * (6 - section) / 6);
        const to = Math.max(0, index - span * (5 - section) / 6);
        if (from === to) continue;
        ctx.strokeStyle = section >= 3 ? colors.highlight : colors.light;
        ctx.globalAlpha = env * (0.14 + section * 0.13);
        ctx.lineWidth = width * (1.02 + section * 0.08);
        ctx.stroke(strokePath(stroke, from, to));
      }
      ctx.globalAlpha = env * 0.9;
      drawTip(ctx, cursor, width, colors);
      ctx.restore();
    },
    reveal(ctx, progress, scale, quality) {
      if (progress > 0) {
        const radius = reach * smooth(progress);
        const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
        light.addColorStop(0, colors.brand);
        light.addColorStop(0.8, colors.brand);
        light.addColorStop(1, colors.brand + '00');
        ctx.fillStyle = light;
        ctx.fill(fill, 'nonzero');
      }
      const glowMix = smooth(progress / 0.18);
      const outlineFade = 1 - 0.76 * progress;
      drawBaseOutline(ctx, OUTLINE_END_ALPHA * outlineFade * (1 - glowMix));
      if (glowMix > 0.001) {
        ctx.save();
        ctx.globalAlpha = outlineFade * glowMix;
        glowStroke(ctx, ink.whole, width, colors.light, config, scale, quality);
        ctx.restore();
      }
      if (progress > 0.8) {
        ctx.save();
        ctx.globalAlpha = 0.8 * smooth((progress - 0.8) / 0.2);
        glowStroke(ctx, eye, width * 0.72, colors.highlight, config, scale, quality);
        ctx.restore();
      }
    },
    full(ctx, pulse, scale, quality, showEye = true) {
      ctx.save();
      if (quality.glowLayers > 0) {
        ctx.shadowColor = colors.brand;
        ctx.shadowBlur = scale * (config.glow.smallRadiusPx + pulse * config.glow.largeRadiusPx * 1.5);
      }
      ctx.fillStyle = colors.brand;
      ctx.fill(fill, 'nonzero');
      ctx.shadowBlur = 0;
      if (pulse > 0) {
        ctx.globalAlpha = pulse * config.glow.pulseOpacity;
        ctx.fillStyle = colors.light;
        ctx.fill(fill, 'nonzero');
      }
      if (showEye) {
        ctx.globalAlpha = 0.64 + pulse * 0.22;
        glowStroke(ctx, eye, width * 0.72, colors.highlight, config, scale, quality);
      }
      ctx.restore();
    },
  };
}
