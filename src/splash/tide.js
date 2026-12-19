import { smooth } from './timeline.js';
import { flare } from './glow.js';

// The horizon stays fixed in the window, independent of the fitted artwork.
// Paint the sky once. Only the strip below the stars needs another pass.
const WIDTH = 1920;
const HEIGHT = 1080;
const WATER = 625;

// Twin wakes follow the ink as it curls inward. Use absolute time so a
// delayed frame or a resize can sample the same arc without a trail buffer.
export function wake(ctx, bounds, progress, colors) {
  const alpha = smooth(progress / 0.28) * smooth((1 - progress) / 0.36);
  if (alpha <= 0.001) return;
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const turn = 0.45 + progress * 4.9;
  const radius = bounds.width * (1.42 - 0.95 * smooth(progress));
  const height = bounds.height * (0.6 + 0.23 * Math.sin(progress * Math.PI));
  ctx.save();
  for (const side of [-1, 1]) {
    const x = cx + side * radius * Math.cos(turn);
    const y = cy + side * height * Math.sin(turn);
    const trail = ctx.createLinearGradient(cx, cy, x, y);
    trail.addColorStop(0, colors.brand + '00');
    trail.addColorStop(0.6, colors.light + '60');
    trail.addColorStop(1, colors.highlight);
    ctx.strokeStyle = trail;
    for (let i = 0; i < 4; i++) {
      const path = new Path2D();
      const spread = Math.sin(i * 9) * 26;
      path.moveTo(x, y);
      for (let j = 1; j <= 32; j++) {
        const t = j / 32;
        const a = turn - t * 1.95;
        path.lineTo(cx + side * (radius + t * (68 + spread)) * Math.cos(a),
          cy + side * (height + t * spread * 1.9) * Math.sin(a));
      }
      ctx.lineWidth = i === 0 ? 2.5 : Math.max(0.85, 1.75 - i * 0.3);
      ctx.globalAlpha = alpha * (i === 0 ? 0.94 : 0.36 - i * 0.08);
      ctx.stroke(path);
    }
    ctx.globalAlpha = alpha;
    flare(ctx, x, y, 42, colors);
  }
  ctx.restore();
}

function sky(ctx, aspect) {
  ctx.save();
  ctx.scale(1, aspect);
  let seed = 4421;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const invRoot = 1 / Math.sqrt(aspect);
  // A faint, broken diagonal band of distant stars. Keep the writing clear.
  for (let i = 0; i < 2100; i++) {
    const x = random() * WIDTH;
    const ridge = 665 - x * 0.34 + 35 * Math.sin(x * 0.008);
    const level = i < 580 ? random() * WATER : ridge + (random() + random() - 1) * 184;
    if (level < 0 || level > WATER) continue;
    const y = level / aspect;
    const edge = smooth(Math.abs(x - WIDTH / 2) / 620);
    const r = (0.6 + (i < 580 ? 2.25 : 1.05) * random() ** 7) * invRoot;
    const alpha = (0.14 + 0.76 * random()) * (0.26 + 0.74 * edge) * smooth((WATER - level) / 135);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = i % 3 ? '#dff6ff' : '#86a7ff';
    if (r > 2.35 * invRoot) {
      const size = r * 5.6;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, size);
      glow.addColorStop(0, i % 3 ? '#f4fcff' : '#c0d5ff');
      glow.addColorStop(0.11, '#a9e6ffbb');
      glow.addColorStop(0.28, '#5bb4ff42');
      glow.addColorStop(0.58, '#2b7eff14');
      glow.addColorStop(1, '#246bff00');
      ctx.fillStyle = glow;
      ctx.fillRect(x - size, y - size, size * 2, size * 2);
    } else {
      ctx.fillRect(x, y, r, r);
    }
  }
  ctx.restore();
}

// Project successive rows of water towards the camera. Wider spacing and
// longer highlights give the foreground its depth.
function swell(ctx, seconds, surge, count, ink, aspect) {
  ctx.clearRect(0, WATER, WIDTH, HEIGHT - WATER);
  const time = seconds * 0.76;
  // Tame vertical wave amplitude gracefully on narrow portrait viewports.
  const ampScale = Math.min(1, 0.45 + 0.55 * aspect);
  const light = ctx.createRadialGradient(960, 868, 0, 960, 868, 480);
  light.addColorStop(0, '#9ffaffcc');
  light.addColorStop(0.22, '#4ba6ff7a');
  light.addColorStop(0.5, '#2068ff2c');
  light.addColorStop(0.78, '#103ea80a');
  light.addColorStop(1, '#0b246100');
  ctx.save();
  ctx.translate(0, 868 * 0.66);
  ctx.scale(1, 0.34);
  ctx.globalAlpha = 0.46 + 0.42 * surge;
  ctx.fillStyle = light;
  ctx.fillRect(480, 388, 960, 960);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#c8f6ff';
  const left = Math.sin(time) * 84;
  const right = Math.cos(time * 0.84) * 68;
  for (let i = 0; i < count; i++) {
    const z = i / (count - 1);
    const depth = z * z;
    const phase = time + z * 7;
    const y = 855 + 275 * depth + 10 * ampScale * Math.sin(phase);
    const crest = 0.56 + 0.44 * Math.sin(z * 8 - time);
    const wing = 0.54 + 0.46 * Math.cos(z * 9 + time * 0.8);
    const path = new Path2D();
    const x0 = 175 + left + z * 370;
    const x1 = 1640 - right - z * 360;
    const middle = 960 + 130 * Math.sin(phase);
    const slope = 32 * ampScale * Math.cos(phase);
    const start = y - (50 - 96 * Math.sin(phase + 0.5)) * ampScale;
    const end = y - (48 - 95 * Math.cos(phase)) * ampScale;
    path.moveTo(-15, start);
    path.bezierCurveTo(x0, y - 280 * ampScale * crest, middle - 310, y - slope, middle, y);
    path.bezierCurveTo(middle + 310, y + slope, x1, y - 315 * ampScale * wing, 1935, end);
    ctx.lineWidth = i % 9 === 0 ? 1.65 : 0.92;
    ctx.globalAlpha = (0.14 + 0.24 * crest + surge * 0.14) * (1 - smooth((z - 0.38) / 0.62));
    ctx.stroke(path);
    // Soft feathered moonlight glints instead of flat blocky foreground dashes.
    const shimmer = 0.5 + 0.5 * Math.sin(i * 151 + time * 3);
    const fade = 1 - smooth((z - 0.18) / 0.78);
    const rx = 960 + (36 + z * 168) * Math.cos(i * 71.3 + time * 0.4);
    const span = (4 + z * 14) * (0.45 + shimmer);
    const rySize = 1.25 / Math.sqrt(aspect);
    ctx.globalAlpha = (0.08 + 0.22 * shimmer) * fade;
    ctx.fillRect(rx - span * 0.5, y - rySize * 0.5, span, rySize);
    ctx.globalAlpha = (0.18 + 0.36 * shimmer) * fade;
    const core = 1.6 + z * 2.2;
    ctx.fillRect(rx - core * 0.5, y - rySize * 0.5, core, rySize);
    // Evaluate highlights on the cubic surface instead of scattering screen-space noise.
    if (z > 0.68) continue;
    for (let j = 0; j < 12; j++) {
      const n = i * 12 + j;
      const t = (n * 0.618034) % 1;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      const px = j % 2 ? -15 * a + x0 * b + (middle - 310) * c + middle * d
        : middle * a + (middle + 310) * b + x1 * c + 1935 * d;
      const py = j % 2 ? start * a + (y - 280 * ampScale * crest) * b + (y - slope) * c + y * d
        : y * a + (y + slope) * b + (y - 315 * ampScale * wing) * c + end * d;
      const glint = 0.5 + 0.5 * Math.cos(n * 46 + time * 4);
      const size = (0.85 + 2.15 * glint ** 4) / Math.sqrt(aspect);
      const height = size * aspect;
      ctx.globalAlpha = (0.18 + glint * 0.72) * (1 - z);
      ctx.fillRect(px - size * 0.5, (n % 5 === 0 ? py - 24 * ampScale * glint : py) - height * 0.5, size, height);
    }
  }
  ctx.globalAlpha = 1;
}

export function createTide(layer, durations) {
  const sea = layer.ownerDocument.createElement('canvas');
  Object.assign(sea.style, { position: 'absolute', inset: '0', width: '100%', height: '100%' });
  layer.append(sea);
  const ctx = sea.getContext('2d');
  if (!ctx) throw new Error('Sea canvas unavailable');
  const arrival = durations.signature + durations.hold + durations.transition;
  let next = 0;
  let ink;
  let aspect = 1;
  return (elapsed, width, height, dpr, quality) => {
    const ratio = Math.min(dpr, 1280 / width, 840 / height);
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    if (w !== sea.width || h !== sea.height || !ink) {
      sea.width = w;
      sea.height = h;
      aspect = (w / WIDTH) / (h / HEIGHT);
      ctx.setTransform(w / WIDTH, 0, 0, h / HEIGHT, 0, 0);
      sky(ctx, aspect);
      ink = ctx.createLinearGradient(0, 0, WIDTH, 0);
      ink.addColorStop(0, '#3253e6');
      ink.addColorStop(0.16, '#08bfff');
      ink.addColorStop(0.5, '#96f8ff');
      ink.addColorStop(0.8, '#6382ff');
      ink.addColorStop(1, '#6e52eb');
    } else if (elapsed < next) return;
    const surge = Math.exp(-(((elapsed - arrival) / 620) ** 2));
    const low = quality.glowLayers === 0;
    swell(ctx, elapsed / 1000, surge, low ? 24 : 43, ink, aspect);
    next = elapsed + (low ? 48 : 30);
  };
}
