import { createInk, locate, sampleStroke, strokePath } from './paths.js';
import { drawTip, glowStroke, inkGradient } from './glow.js';
import { smooth } from './timeline.js';

export function createWhale(artwork, config) {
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
  return {
    strokes,
    outline(ctx, progress, scale, quality) {
      const frame = ink.at(progress);
      glowStroke(ctx, frame.path, width, inkGradient(ctx, bounds, colors), config, scale, quality);
      drawTip(ctx, frame, width, colors);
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
      ctx.save();
      ctx.globalAlpha = 1 - 0.76 * progress;
      glowStroke(ctx, ink.whole, width, colors.light, config, scale, quality);
      ctx.globalAlpha = 0.8 * smooth((progress - 0.8) / 0.2);
      glowStroke(ctx, eye, width * 0.72, colors.highlight, config, scale, quality);
      ctx.restore();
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
