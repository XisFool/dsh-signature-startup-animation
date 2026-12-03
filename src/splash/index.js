import { readArtwork } from './paths.js';
import { createSignature } from './signature.js';
import { createWhale } from './whale.js';
import { createParticles } from './particles.js';
import { createQuality, createTimeline, smooth } from './timeline.js';

const ASSET_LOAD_TIMEOUT_MS = 2400;

async function loadAssets(window, signal) {
  async function read(name, type) {
    const response = await window.fetch(new URL('../assets/' + name, import.meta.url), { signal });
    if (!response.ok) throw new Error('Could not load splash asset ' + name);
    return response[type]();
  }
  const [defaults, signature, whale] = await Promise.all([
    read('config.json', 'json'),
    read('signature.svg', 'text'),
    read('whale.svg', 'text'),
  ]);
  return { defaults, signature, whale };
}

function resolveConfig(defaults, overrides) {
  const config = Object.fromEntries(Object.entries(defaults).map(([key, value]) =>
    [key, { ...value, ...overrides?.[key] }]));
  if (overrides?.whale) config.whale = { ...overrides.whale };
  const nonnegative = value => Number.isFinite(value) && value >= 0;
  if (!['width', 'height'].every(key => Number.isFinite(config.logicalSize[key]) && config.logicalSize[key] > 0)
    || !Object.values(config.durationMs).every(nonnegative)
    || !Object.values(config.glow).every(nonnegative)
    || !Object.values(config.colors).every(color => /^#[\da-f]{6}$/i.test(color))
    || !Number.isSafeInteger(config.particles.count) || !Number.isSafeInteger(config.particles.minimum)
    || config.particles.minimum < 1 || config.particles.count < config.particles.minimum
    || (config.particles.radiusScale !== undefined && (!Number.isFinite(config.particles.radiusScale) || config.particles.radiusScale <= 0))
    || (config.particles.motionOffset !== undefined && typeof config.particles.motionOffset !== 'boolean')
    || (config.whale?.widthRatio !== undefined && (!Number.isFinite(config.whale.widthRatio) || config.whale.widthRatio <= 0 || config.whale.widthRatio > 1))
    || (config.whale?.fillMode !== undefined && config.whale.fillMode !== 'radial' && config.whale.fillMode !== 'linear')
    || (config.whale?.pulseMode !== undefined && config.whale.pulseMode !== 'static' && config.whale.pulseMode !== 'faint')) {
    throw new Error('Invalid splash configuration');
  }
  return config;
}

function createScene(document, asset, config, reduced) {
  const window = document.defaultView;
  const whale = createWhale(document, readArtwork(window, asset.whale, 'path'), config);
  const quality = createQuality(config.particles);
  if (reduced) {
    return {
      duration: config.durationMs.reducedMotion,
      quality,
      draw(ctx, elapsed, scale) {
        const progress = elapsed / config.durationMs.reducedMotion;
        ctx.globalAlpha = progress < 0.34 ? smooth(progress / 0.34) : 1;
        whale.full(ctx, 0, scale, quality, false);
        return progress > 0.62 ? smooth((1 - progress) / 0.38) : 1;
      },
    };
  }
  const signature = createSignature(document, readArtwork(window, asset.signature, 'path[id^="signature-"]'), config);
  let particles;
  const timeline = createTimeline(config.durationMs);
  return {
    duration: timeline.duration,
    quality,
    draw(ctx, elapsed, scale) {
      const { name, progress } = timeline.at(elapsed);
      switch (name) {
        case 'signature':
          signature.write(ctx, progress, scale, quality);
          break;
        case 'hold':
          ctx.globalAlpha = 1;
          signature.hold(ctx, scale, quality);
          break;
        case 'transition': {
          ctx.globalAlpha = 1 - smooth(progress / 0.48);
          if (ctx.globalAlpha > 0) signature.hold(ctx, scale, quality);
          particles ??= createParticles(document, signature, whale, config);
          const handoff = smooth((progress - 0.80) / 0.20);
          if (handoff > 0.001) whale.baseOutline(ctx, handoff * whale.baseOutlineAlpha);
          if (1 - handoff > 0.001) {
            ctx.globalAlpha = 1;
            particles(ctx, progress, 1 - handoff, quality);
          }
          break;
        }
        case 'whaleOutline':
          whale.outline(ctx, progress, scale, quality);
          break;
        case 'whaleFill':
          whale.reveal(ctx, progress, scale, quality);
          break;
        case 'whalePulse': {
          const pulse = config.whale?.pulseMode === 'faint' ? (Math.sin(progress * Math.PI) ** 2) / 3 : 0;
          whale.full(ctx, pulse, scale, quality);
          break;
        }
        case 'fade':
          whale.full(ctx, 0, scale, quality);
          return 1 - smooth(progress);
      }
      return 1;
    },
  };
}

/**
 * Play inside a positioned, visible container. Resolves after cleanup for every
 * exit, including an asset or rendering error. onSkip fires at the start of a
 * user skip, onDone receives the outcome after the overlay has been removed.
 * waitForStart may defer drawing with the overlay mounted and skip available.
 */
export function playSplash(container, { config, onSkip, onDone, onStart, signal, assets, waitForStart } = {}) {
  const document = container.ownerDocument;
  const window = document.defaultView;
  const lifetime = new AbortController();
  const preparation = new AbortController();
  const { promise, resolve } = Promise.withResolvers();
  const layer = document.createElement('div');
  const canvas = document.createElement('canvas');
  const initialBackground = config?.colors?.background ?? assets?.defaults?.colors?.background ?? '#0A0A0F';
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    position: 'absolute', inset: '0', zIndex: '2147483647', overflow: 'hidden',
    background: initialBackground, opacity: '1', pointerEvents: 'auto', touchAction: 'none',
  });
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });
  layer.append(canvas);
  let frame;
  let frameTimer;
  let timer;
  let finished = false;
  let skipping = false;
  let currentOpacity = 1;
  let liveConfig;

  function notify(callback, outcome) {
    try {
      callback?.(outcome);
    } catch (error) {
      console.warn('Startup animation callback failed', error);
    }
  }

  function finish(reason, error) {
    if (finished) return;
    finished = true;
    lifetime.abort();
    preparation.abort();
    window.cancelAnimationFrame(frame);
    window.clearTimeout(frameTimer);
    window.clearTimeout(timer);
    layer.remove();
    const outcome = error === undefined ? { reason } : { reason, error };
    notify(onDone, outcome);
    resolve(outcome);
  }

  function skip(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (skipping || finished) return;
    skipping = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(frameTimer);
    window.clearTimeout(timer);
    preparation.abort();
    if (currentOpacity <= 0.001) {
      notify(onSkip, { reason: 'skipped' });
      finish('skipped');
      return;
    }
    const ms = liveConfig?.durationMs.skipFade ?? assets?.defaults.durationMs.skipFade ?? 300;
    const fadeMs = Math.max(1, Math.round(ms * currentOpacity));
    layer.style.opacity = String(currentOpacity);
    void layer.offsetWidth;
    layer.style.transition = `opacity ${fadeMs}ms ease-out`;
    layer.style.opacity = '0';
    currentOpacity = 0;
    timer = window.setTimeout(() => finish('skipped'), fadeMs);
    notify(onSkip, { reason: 'skipped' });
  }

  async function start() {
    if (signal?.aborted) {
      finish('aborted');
      return;
    }
    const listener = { signal: lifetime.signal, capture: true };
    signal?.addEventListener('abort', () => finish('aborted'), listener);
    window.addEventListener('keydown', skip, listener);
    window.addEventListener('pointerdown', skip, listener);
    container.append(layer);
    timer = window.setTimeout(() => finish('error', new Error('Splash assets timed out')), ASSET_LOAD_TIMEOUT_MS);
    const resource = assets ?? await loadAssets(window, preparation.signal);
    if (finished || skipping) return;
    window.clearTimeout(timer);

    liveConfig = resolveConfig(resource.defaults, config);
    const { logicalSize, colors } = liveConfig;
    layer.style.background = `radial-gradient(ellipse at center, ${colors.backgroundCenter} 0%, ${colors.background} 74%)`;
    if (waitForStart) {
      await waitForStart(preparation.signal);
      if (finished || skipping) return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scene = createScene(document, resource, liveConfig, reduced);
    timer = window.setTimeout(() => finish('error', new Error('Splash rendering timed out')), scene.duration + 900);

    let startTime;
    let previous;
    let cssWidth = 0;
    let cssHeight = 0;
    let pixelRatio = 0;
    let scale;
    let originX;
    let originY;
    function scheduleFrame() {
      let pending = true;
      const advance = () => {
        if (!pending) return;
        pending = false;
        window.cancelAnimationFrame(frame);
        window.clearTimeout(frameTimer);
        if (!finished && !skipping) draw(window.performance.now());
      };
      frame = window.requestAnimationFrame(advance);
      // Some Windows WebContentsViews can paint without receiving begin-frame callbacks.
      frameTimer = window.setTimeout(advance, 1000 / 60);
    }
    const draw = now => {
      try {
        const width = layer.clientWidth;
        const height = layer.clientHeight;
        const dpr = window.devicePixelRatio;
        if (!width || !height) {
          scheduleFrame();
          return;
        }
        if (width !== cssWidth || height !== cssHeight || dpr !== pixelRatio) {
          [cssWidth, cssHeight, pixelRatio] = [width, height, dpr];
          canvas.width = Math.round(width * dpr);
          canvas.height = Math.round(height * dpr);
          scale = Math.min(canvas.width / logicalSize.width, canvas.height / logicalSize.height);
          originX = (canvas.width - logicalSize.width * scale) / 2;
          originY = (canvas.height - logicalSize.height * scale) / 2;
        }
        startTime ??= now;
        const elapsed = now - startTime;
        if (elapsed >= scene.duration) {
          finish('played');
          return;
        }
        if (previous !== undefined) scene.quality.observe(now - previous);
        ctx.resetTransform();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(scale, 0, 0, scale, originX, originY);
        ctx.globalAlpha = 1;
        currentOpacity = scene.draw(ctx, elapsed, scale);
        layer.style.opacity = String(currentOpacity);
        if (previous === undefined) notify(onStart, { durationMs: scene.duration, reducedMotion: reduced });
        previous = now;
        if (!finished && !skipping) scheduleFrame();
      } catch (error) {
        finish('error', error);
      }
    };
    draw(window.performance.now());
  }

  void start().catch(error => {
    if (!skipping) finish('error', error);
  });
  return promise;
}
