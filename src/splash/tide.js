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
    for (let i = 0; i < 5; i++) {
      const path = new Path2D();
      const spread = Math.sin(i * 9) * 28;
      path.moveTo(x, y);
      for (let j = 1; j <= 32; j++) {
        const t = j / 32;
        const a = turn - t * 1.95;
        path.lineTo(cx + side * (radius + t * (70 + spread)) * Math.cos(a),
          cy + side * (height + t * spread * 2) * Math.sin(a));
      }
      ctx.lineWidth = i === 0 ? 2.8 : 1.2;
      ctx.globalAlpha = alpha * (i === 0 ? 1 : 0.4);
      ctx.stroke(path);
    }
    ctx.globalAlpha = alpha;
    flare(ctx, x, y, 48, colors);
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
  // A faint, broken diagonal band of distant stars. Keep the writing clear.
  for (let i = 0; i < 2100; i++) {
    const x = random() * WIDTH;
    const ridge = 665 - x * 0.34 + 35 * Math.sin(x * 0.008);
    const level = i < 580 ? random() * WATER : ridge + (random() + random() - 1) * 184;
    if (level < 0 || level > WATER) continue;
    const y = level / aspect;
    const edge = smooth(Math.abs(x - WIDTH / 2) / 650);
    const r = (0.65 + (i < 580 ? 2.3 : 1.1) * random() ** 7) / Math.sqrt(aspect);
    ctx.globalAlpha = (0.15 + 0.78 * random()) * (0.24 + 0.76 * edge) * smooth((WATER - level) / 115);
    ctx.fillStyle = i % 3 ? '#daf5ff' : '#789bff';
    ctx.fillRect(x, y, r, r);
    if (r > 2.52 / Math.sqrt(aspect)) {
      const size = r * 5;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, size);
      glow.addColorStop(0, '#75cdff8c');
      glow.addColorStop(0.28, '#2d91ff40');
      glow.addColorStop(1, '#246bff00');
      ctx.fillStyle = glow;
      ctx.fillRect(x - size, y - size, size * 2, size * 2);
    }
  }
  ctx.restore();
}

// Project successive rows of water towards the camera. Wider spacing and
// longer highlights give the foreground its depth.
function swell(ctx, seconds, surge, count, ink) {
  ctx.clearRect(0, WATER, WIDTH, HEIGHT - WATER);
  const time = seconds * 0.76;
  const light = ctx.createRadialGradient(960, 870, 0, 960, 870, 360);
  light.addColorStop(0, '#90fbff');
  light.addColorStop(0.35, '#368fff65');
  light.addColorStop(1, '#1f5fff00');
  ctx.save();
  ctx.translate(0, 870 * 0.72);
  ctx.scale(1, 0.28);
  ctx.globalAlpha = 0.52 + 0.44 * surge;
  ctx.fillStyle = light;
  ctx.fillRect(600, 510, 720, 720);
  ctx.restore();
  ctx.strokeStyle = ink;
  ctx.fillStyle = '#baf5ff';
  const left = Math.sin(time) * 84;
  const right = Math.cos(time * 0.84) * 68;
  for (let i = 0; i < count; i++) {
    const z = i / (count - 1);
    const depth = z * z;
    const phase = time + z * 7;
    const y = 855 + 275 * depth + 10 * Math.sin(phase);
    const crest = 0.56 + 0.44 * Math.sin(z * 8 - time);
    const wing = 0.54 + 0.46 * Math.cos(z * 9 + time * 0.8);
    const path = new Path2D();
    const x0 = 175 + left + z * 370;
    const x1 = 1640 - right - z * 360;
    const middle = 960 + 130 * Math.sin(phase);
    const slope = 32 * Math.cos(phase);
    const start = y - 50 + 96 * Math.sin(phase + 0.5);
    const end = y - 48 + 95 * Math.cos(phase);
    path.moveTo(-15, start);
    path.bezierCurveTo(x0, y - 280 * crest, middle - 310, y - slope, middle, y);
    path.bezierCurveTo(middle + 310, y + slope, x1, y - 315 * wing, 1935, end);
    ctx.lineWidth = i % 9 === 0 ? 1.7 : 0.95;
    ctx.globalAlpha = (0.16 + 0.25 * crest + surge * 0.14) * (1 - smooth((z - 0.5) / 0.5));
    ctx.stroke(path);
    // Narrow, broken reflections. Positions are tied to the same phase as the wave.
    const shimmer = 0.5 + 0.5 * Math.sin(i * 151 + time * 3);
    ctx.globalAlpha = (0.25 + 0.52 * shimmer) * (1 - z);
    const x = 960 + (40 + z * 178) * Math.cos(i * 71.3 + time * 0.4);
    ctx.fillRect(x, y, (2 + z * 16) * (0.4 + shimmer), 1.8);
    // Evaluate highlights on the cubic surface instead of scattering screen-space noise.
    if (z > 0.7) continue;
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
      const py = j % 2 ? start * a + (y - 280 * crest) * b + (y - slope) * c + y * d
        : y * a + (y + slope) * b + (y - 315 * wing) * c + end * d;
      const glint = 0.5 + 0.5 * Math.cos(n * 46 + time * 4);
      const size = 0.8 + 2.4 * glint ** 4;
      ctx.globalAlpha = (0.22 + glint * 0.78) * (1 - z);
      ctx.fillRect(px, n % 5 === 0 ? py - 28 * glint : py, size, size);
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
  return (elapsed, width, height, dpr, quality) => {
    const ratio = Math.min(dpr, 1280 / width, 840 / height);
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    if (w !== sea.width || h !== sea.height || !ink) {
      sea.width = w;
      sea.height = h;
      ctx.setTransform(w / WIDTH, 0, 0, h / HEIGHT, 0, 0);
      sky(ctx, (w / WIDTH) / (h / HEIGHT));
      ink = ctx.createLinearGradient(0, 0, WIDTH, 0);
      ink.addColorStop(0, '#375aff');
      ink.addColorStop(0.15, '#00ccff');
      ink.addColorStop(0.5, '#81faff');
      ink.addColorStop(0.8, '#667bff');
      ink.addColorStop(1, '#7353ff');
    } else if (elapsed < next) return;
    const surge = Math.exp(-(((elapsed - arrival) / 620) ** 2));
    const low = quality.glowLayers === 0;
    swell(ctx, elapsed / 1000, surge, low ? 24 : 43, ink);
    next = elapsed + (low ? 48 : 30);
  };
}
