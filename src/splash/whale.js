import { createInk, locate, sampleStroke, strokePath } from './paths.js';
import { drawTip, flare } from './glow.js';
import { mix, smooth } from './timeline.js';

const BASE_OUTLINE_ALPHA = 0.58;
const OUTLINE_END_ALPHA = 0.78;

export function createWhale(document, artwork, config) {
  const widthRatio = config.whale?.widthRatio ?? 0.205;
  const fillMode = config.whale?.fillMode ?? 'radial';
  const location = locate(artwork, config.logicalSize, widthRatio);
  const { bounds } = location;
  const contours = artwork.paths[0].match(/M[^M]+/g);
  if (contours?.length !== 4) throw new Error('Unexpected official whale contours');
  // The third subpath is the eye in the unmodified official SVG.
  const paths = contours.map(d => sampleStroke(d, location));
  const strokes = paths.filter((_, index) => index !== 2);
  const eyeRim = paths[2].points;
  const opposite = eyeRim[Math.floor(eyeRim.length / 2)];
  const eyeX = (eyeRim[0].x + opposite.x) / 2;
  const eyeY = (eyeRim[0].y + opposite.y) / 2;
  const ink = createInk(strokes, 0.012);
  const fill = new Path2D();
  fill.addPath(new Path2D(artwork.paths[0]),
    new DOMMatrix([location.scale, 0, 0, location.scale, location.x, location.y]));
  const { colors } = config;
  const width = 3.7;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const reach = Math.hypot(bounds.width, bounds.height) * 0.63;
  const padding = Math.max(12 + 3 * config.glow.largeRadiusPx, Math.ceil(bounds.width * 0.22));
  const tile = {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2,
  };
  let staticCache;
  let cacheScale;
  let cacheLayers;

  // Directional axis for soft-edge linear body fill.
  const dirX = 0.96;
  const dirY = -0.28;
  const cornerProjs = [
    bounds.x * dirX + bounds.y * dirY,
    (bounds.x + bounds.width) * dirX + bounds.y * dirY,
    bounds.x * dirX + (bounds.y + bounds.height) * dirY,
    (bounds.x + bounds.width) * dirX + (bounds.y + bounds.height) * dirY,
  ];
  const minProj = Math.min(...cornerProjs);
  const maxProj = Math.max(...cornerProjs);
  const feather = bounds.width * 0.72;
  const auraRx = bounds.width * 0.5 + padding - 6;
  const auraRy = bounds.height * 0.5 + padding - 6;

  function paintAura(ctx, alpha) {
    if (alpha <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(auraRx / auraRy, 1);
    const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, auraRy);
    aura.addColorStop(0, '#4d78ff38');
    aura.addColorStop(0.38, '#3b6dff1e');
    aura.addColorStop(0.72, '#1a42b80a');
    aura.addColorStop(1, '#0b246100');
    ctx.fillStyle = aura;
    ctx.fillRect(-auraRy, -auraRy, auraRy * 2, auraRy * 2);
    ctx.restore();
  }

  function caption(ctx, opacity) {
    if (opacity <= 0.001) return;
    const eased = smooth(opacity);
    const ruleY = cy + bounds.height * 0.5 + 48;
    const ruleHalf = 54 * eased;
    ctx.save();
    // Delicate luminous hairline framing the lockup.
    if (ruleHalf > 1) {
      const rule = ctx.createLinearGradient(cx - ruleHalf, ruleY, cx + ruleHalf, ruleY);
      rule.addColorStop(0, colors.light + '00');
      rule.addColorStop(0.5, colors.light + 'b8');
      rule.addColorStop(1, colors.light + '00');
      ctx.globalAlpha = eased * 0.82;
      ctx.fillStyle = rule;
      ctx.fillRect(cx - ruleHalf, ruleY, ruleHalf * 2, 1.4);
    }
    ctx.globalAlpha = eased * 0.88;
    ctx.fillStyle = '#e0f1ff';
    ctx.font = '500 22px "Segoe UI", "Inter", system-ui, sans-serif';
    ctx.letterSpacing = '9px';
    ctx.textAlign = 'center';
    ctx.fillText('DEEPSEEK HARNESS', cx + 4.5, ruleY + 46 + (1 - eased) * 10);
    ctx.restore();
  }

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

  function paintStatic(ctx, scale, quality) {
    ctx.save();
    if (quality.glowLayers > 0) paintAura(ctx, 0.9);
    if (quality.glowLayers > 0) {
      ctx.shadowColor = colors.brand;
      ctx.shadowBlur = scale * config.glow.smallRadiusPx * 1.1;
    }
    ctx.fillStyle = colors.brand;
    ctx.fill(fill, 'nonzero');
    ctx.shadowBlur = 0;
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
      caption(ctx, smooth((progress - 0.3) / 0.7));
      if (progress > 0) {
        const p = smooth(progress);
        if (quality.glowLayers > 0) paintAura(ctx, 0.9 * p);
        let light;
        if (fillMode === 'linear') {
          const headProj = minProj + (maxProj - minProj + feather) * p;
          const tailProj = headProj - feather;
          light = ctx.createLinearGradient(tailProj * dirX, tailProj * dirY, headProj * dirX, headProj * dirY);
          light.addColorStop(0, colors.brand);
          light.addColorStop(0.36, '#5284ff');
          light.addColorStop(0.58, '#78ccff');
          light.addColorStop(0.72, '#c8eeff');
          light.addColorStop(0.86, '#70b6ff44');
          light.addColorStop(1, colors.brand + '00');
        } else {
          const radius = reach * p;
          light = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
          light.addColorStop(0, colors.brand);
          light.addColorStop(0.8, colors.brand);
          light.addColorStop(1, colors.brand + '00');
        }
        ctx.fillStyle = light;
        ctx.fill(fill, 'nonzero');
      }
      drawBaseOutline(ctx, OUTLINE_END_ALPHA * (1 - smooth(progress)));
      if (progress > 0.5 && progress < 1) {
        ctx.save();
        ctx.globalAlpha = 0.85 * Math.sin((progress - 0.5) / 0.5 * Math.PI) ** 2;
        flare(ctx, eyeX, eyeY, 30, colors);
        ctx.restore();
      }
    },
    full(ctx, pulse, scale, quality, showEye = true) {
      if (showEye) caption(ctx, 1);
      if (pulse <= 0) {
        if (!staticCache || cacheScale !== scale || cacheLayers !== quality.glowLayers) {
          staticCache = document.createElement('canvas');
          staticCache.width = Math.max(1, Math.ceil(tile.width * scale));
          staticCache.height = Math.max(1, Math.ceil(tile.height * scale));
          const cached = staticCache.getContext('2d');
          if (!cached) throw new Error('Whale cache unavailable');
          cached.setTransform(scale, 0, 0, scale, -tile.x * scale, -tile.y * scale);
          paintStatic(cached, scale, quality);
          cacheScale = scale;
          cacheLayers = quality.glowLayers;
        }
        ctx.drawImage(staticCache, tile.x, tile.y, staticCache.width / scale, staticCache.height / scale);
        return;
      }
      ctx.save();
      if (quality.glowLayers > 0) paintAura(ctx, 0.9 + pulse * 0.1);
      if (quality.glowLayers > 0) {
        ctx.shadowColor = colors.brand;
        ctx.shadowBlur = scale * (config.glow.smallRadiusPx + pulse * config.glow.largeRadiusPx * 1.5);
      }
      ctx.fillStyle = colors.brand;
      ctx.fill(fill, 'nonzero');
      ctx.shadowBlur = 0;
      ctx.globalAlpha = pulse * config.glow.pulseOpacity;
      ctx.fillStyle = colors.light;
      ctx.fill(fill, 'nonzero');
      ctx.restore();
    },
  };
}
