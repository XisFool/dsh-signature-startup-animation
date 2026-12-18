import { createInk, locate, sampleStroke } from './paths.js';
import { drawTip, inkGradient } from './glow.js';

export function createSignature(document, artwork, config) {
  const location = locate(artwork, config.logicalSize, 0.6);
  const strokes = artwork.paths.map(path => sampleStroke(path, location));
  const ink = createInk(strokes, 0.024);
  const width = 5.4;
  const { bounds } = location;
  const padding = 12 + 3 * config.glow.largeRadiusPx;
  const tile = {
    x: bounds.x - padding,
    y: bounds.y - padding,
    width: bounds.width + padding * 2,
    height: bounds.height + padding * 2,
  };
  let cache;
  let cacheScale;
  let cacheLayers;

  function paint(ctx, path, quality) {
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    if (quality.glowLayers) {
      ctx.strokeStyle = config.colors.brand + '36';
      ctx.lineWidth = width + 4;
      ctx.stroke(path);
    }
    ctx.strokeStyle = inkGradient(ctx, bounds, config.colors);
    ctx.lineWidth = width;
    ctx.stroke(path);
    ctx.restore();
  }

  return {
    strokes,
    bounds,
    write(ctx, progress, quality) {
      const frame = ink.at(progress);
      paint(ctx, frame.path, quality);
      drawTip(ctx, frame, width, config.colors);
    },
    hold(ctx, scale, quality) {
      if (!cache || cacheScale !== scale || cacheLayers !== quality.glowLayers) {
        cache = document.createElement('canvas');
        cache.width = Math.ceil(tile.width * scale);
        cache.height = Math.ceil(tile.height * scale);
        const cached = cache.getContext('2d');
        if (!cached) throw new Error('Signature cache unavailable');
        cached.setTransform(scale, 0, 0, scale, -tile.x * scale, -tile.y * scale);
        paint(cached, ink.whole, quality);
        cacheScale = scale;
        cacheLayers = quality.glowLayers;
      }
      ctx.drawImage(cache, tile.x, tile.y, cache.width / scale, cache.height / scale);
    },
  };
}
