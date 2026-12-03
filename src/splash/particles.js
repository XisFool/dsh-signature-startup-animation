import { distribute } from './paths.js';
import { clamp, mix, smooth } from './timeline.js';

export const PAIR_START_ANGLE = 5.401794;
export const PAIR_DIRECTION = -1;
const DOWNGRADE_FADE_MS = 100;

function randomSequence() {
  let seed = 26277;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function makeSprite(document, color) {
  const image = document.createElement('canvas');
  image.width = image.height = 32;
  const ctx = image.getContext('2d');
  if (!ctx) throw new Error('Particle cache unavailable');
  const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, color);
  glow.addColorStop(0.24, color);
  glow.addColorStop(0.54, color + '66');
  glow.addColorStop(1, color + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 32, 32);
  return image;
}

export function splitParticleCounts(total) {
  const converge = Math.round(total * 5 / 8);
  return { converge, dissipate: total - converge };
}

export function nestOrder(items) {
  if (items.length <= 2) return items.slice();
  const evens = [];
  const odds = [];
  for (let index = 0; index < items.length; index += 1) {
    (index % 2 === 0 ? evens : odds).push(items[index]);
  }
  return [...nestOrder(evens), ...nestOrder(odds)];
}

export function pairConverging(sources, targets, center, startAngle = PAIR_START_ANGLE, direction = PAIR_DIRECTION) {
  const orderedSources = sources
    .map((point, index) => ({ ...point, u: index / Math.max(1, sources.length - 1), origIndex: index }))
    .sort((a, b) => a.x - b.x || a.y - b.y || a.origIndex - b.origIndex);
  const twoPi = 2 * Math.PI;
  const orderedTargets = targets
    .map((point, index) => {
      const raw = Math.atan2(point.y - center.y, point.x - center.x);
      const angle = ((direction * (raw - startAngle)) % twoPi + twoPi) % twoPi;
      return { x: point.x, y: point.y, angle, origIndex: index };
    })
    .sort((a, b) => a.angle - b.angle || a.origIndex - b.origIndex);
  return orderedSources.map((source, index) => ({ source, target: orderedTargets[index] }));
}

export function createParticles(document, signature, whale, config) {
  const count = config.particles.count;
  const radiusScale = config.particles.radiusScale ?? 1;
  const motionOffset = Boolean(config.particles.motionOffset);
  const { converge: convergeCount, dissipate: dissipateCount } = splitParticleCounts(count);
  const convergeSources = distribute(signature.strokes, convergeCount);
  const convergeTargets = distribute(whale.strokes, convergeCount);
  const dissipateSources = dissipateCount > 0 ? distribute(signature.strokes, dissipateCount) : [];
  const center = {
    x: whale.bounds.x + whale.bounds.width / 2,
    y: whale.bounds.y + whale.bounds.height / 2,
  };
  const paired = pairConverging(convergeSources, convergeTargets, center);
  const random = randomSequence();
  const colors = [config.colors.brand, config.colors.light, config.colors.highlight];
  const sprites = colors.map(color => makeSprite(document, color));
  const { x: sigX, width: sigWidth } = signature.bounds;
  const colorFor = point => sprites[Math.min(2, Math.floor(clamp((point.x - sigX) / sigWidth) * 3))];

  const rawConverge = paired.map(({ source, target }) => {
    const dx = 20 + (random() - 0.40) * 160;
    const dy = -35 + (random() - 0.55) * 122;
    const delay = random() * 0.17;
    const radius = (1.6 + random() * 3.3) * radiusScale;
    const alpha = 0.27 + random() * 0.65;
    const lateral = (random() - 0.5) * 38;
    return { source, target, sprite: colorFor(source), dx, dy, delay, radius, alpha, u: source.u, lateral };
  });
  const rawDissipate = dissipateSources.map((source, index) => ({
    source,
    target: undefined,
    sprite: colorFor(source),
    dx: 20 + (random() - 0.40) * 160,
    dy: -35 + (random() - 0.55) * 122,
    delay: random() * 0.17,
    radius: (1.6 + random() * 3.3) * radiusScale,
    alpha: 0.27 + random() * 0.65,
    u: index / Math.max(1, dissipateSources.length - 1),
    lateral: 0,
  }));

  const convergeParticles = nestOrder(rawConverge);
  const dissipateParticles = nestOrder(rawDissipate);
  const transitionMs = config.durationMs.transition || 1200;

  let activeKeep;
  const fadingRanges = [];

  function drawRange(ctx, list, from, to, progress, scatter, drip, opacity, fade) {
    if (fade <= 0.001) return;
    for (let index = from; index < to; index += 1) {
      const p = list[index];
      let x = p.source.x + scatter * p.dx;
      let y = p.source.y + scatter * p.dy;
      let alpha = (1 - smooth((progress - 0.25) / 0.75)) * p.alpha;
      if (p.target) {
        let converge;
        if (motionOffset) {
          const start = 0.24 + p.delay * 0.5 + p.u * 0.16;
          converge = smooth((progress - start) / (1 - start));
        } else {
          converge = smooth((progress - 0.26 - p.delay) / (0.74 - p.delay));
        }
        let mx = mix(x, p.target.x, converge);
        let my = mix(y, p.target.y, converge);
        if (motionOffset) {
          const vx = p.target.x - x;
          const vy = p.target.y - y;
          const len = Math.hypot(vx, vy) || 1;
          const arc = Math.sin(converge * Math.PI) * p.lateral;
          mx += (-vy / len) * arc;
          my += (vx / len) * arc;
        }
        x = mx;
        y = my;
        alpha = mix(p.alpha * (1 - 0.54 * scatter), p.alpha * 0.53, converge);
      }
      const effectiveAlpha = drip * alpha * opacity * fade;
      if (effectiveAlpha <= 0.001) continue;
      const radius = p.radius * (1 + 0.45 * scatter);
      ctx.globalAlpha = effectiveAlpha;
      ctx.drawImage(p.sprite, x - radius, y - radius, radius * 2, radius * 2);
    }
  }

  return (ctx, progress, opacity, quality) => {
    const scatter = 1 - (1 - clamp(progress / 0.66)) ** 2;
    const drip = smooth(progress / 0.16);
    const requestedKeep = Math.min(count, quality.count);
    const tMs = progress * transitionMs;
    if (activeKeep === undefined) {
      activeKeep = requestedKeep;
    } else if (requestedKeep < activeKeep) {
      const prev = splitParticleCounts(activeKeep);
      const next = splitParticleCounts(requestedKeep);
      if (prev.converge > next.converge) {
        fadingRanges.push({ list: convergeParticles, from: next.converge, to: prev.converge, startMs: tMs });
      }
      if (prev.dissipate > next.dissipate) {
        fadingRanges.push({ list: dissipateParticles, from: next.dissipate, to: prev.dissipate, startMs: tMs });
      }
      activeKeep = requestedKeep;
    }
    for (let i = fadingRanges.length - 1; i >= 0; i -= 1) {
      if (tMs - fadingRanges[i].startMs >= DOWNGRADE_FADE_MS) {
        fadingRanges.splice(i, 1);
      }
    }
    if (opacity <= 0.001 || drip <= 0.001) return;
    const activeCounts = splitParticleCounts(activeKeep);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    drawRange(ctx, convergeParticles, 0, activeCounts.converge, progress, scatter, drip, opacity, 1);
    drawRange(ctx, dissipateParticles, 0, activeCounts.dissipate, progress, scatter, drip, opacity, 1);
    for (let i = 0; i < fadingRanges.length; i += 1) {
      const range = fadingRanges[i];
      const fade = 1 - smooth((tMs - range.startMs) / DOWNGRADE_FADE_MS);
      drawRange(ctx, range.list, range.from, range.to, progress, scatter, drip, opacity, fade);
    }
    ctx.restore();
  };
}
