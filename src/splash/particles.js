import { distribute } from './paths.js';
import { clamp, mix, smooth } from './timeline.js';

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

export function createParticles(document, signature, whale, config) {
  const count = config.particles.count;
  const sources = distribute(signature.strokes, count);
  const targets = distribute(whale.strokes, Math.max(1, Math.ceil(count * 0.62)));
  const random = randomSequence();
  const colors = [config.colors.brand, config.colors.light, config.colors.highlight];
  const sprites = colors.map(color => makeSprite(document, color));
  const particles = sources.map((source, index) => {
    const target = index % 8 < 5 ? targets[(index * 13) % targets.length] : undefined;
    const { x, width } = signature.bounds;
    const color = Math.min(2, Math.floor(clamp((source.x - x) / width) * 3));
    return {
      source,
      target,
      sprite: sprites[color],
      dx: 20 + (random() - 0.40) * 160,
      dy: -35 + (random() - 0.55) * 122,
      delay: random() * 0.17,
      radius: 1.6 + random() * 3.3,
      alpha: 0.27 + random() * 0.65,
    };
  });
  return (ctx, progress, opacity, quality) => {
    const scatter = 1 - (1 - clamp(progress / 0.66)) ** 2;
    const drip = smooth(progress / 0.16);
    if (opacity <= 0.001 || drip <= 0.001) return;
    const keep = Math.min(count, quality.count);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let index = 0; index < keep; index += 1) {
      const p = particles[Math.floor(index * count / keep)];
      let x = p.source.x + scatter * p.dx;
      let y = p.source.y + scatter * p.dy;
      let alpha = (1 - smooth((progress - 0.25) / 0.75)) * p.alpha;
      if (p.target) {
        const converge = smooth((progress - 0.26 - p.delay) / (0.74 - p.delay));
        x = mix(x, p.target.x, converge);
        y = mix(y, p.target.y, converge);
        alpha = mix(p.alpha * (1 - 0.54 * scatter), p.alpha * 0.53, converge);
      }
      const effectiveAlpha = drip * alpha * opacity;
      if (effectiveAlpha <= 0.001) continue;
      const radius = p.radius * (1 + 0.45 * scatter);
      ctx.globalAlpha = effectiveAlpha;
      ctx.drawImage(p.sprite, x - radius, y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  };
}
