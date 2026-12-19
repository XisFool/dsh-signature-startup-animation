(() => {
  // src/splash/timeline.js
  var clamp = (value) => Math.min(1, Math.max(0, value));
  var mix = (from, to, amount) => from + (to - from) * amount;
  var smooth = (value) => {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  };
  function createTimeline(durations) {
    let end = 0;
    const stages = ["signature", "hold", "transition", "whaleOutline", "whaleFill", "whalePulse", "fade"].map((name) => {
      const start2 = end;
      const duration = durations[name];
      end += duration;
      return { name, start: start2, duration, end };
    });
    return {
      duration: end,
      at(elapsed) {
        const stage = stages.find((item) => elapsed < item.end);
        return stage && { name: stage.name, progress: clamp((elapsed - stage.start) / stage.duration) };
      }
    };
  }
  function createQuality(particles) {
    return {
      count: particles.count,
      glowLayers: 2,
      slowFrames: 0,
      observe(frameTime) {
        this.slowFrames = frameTime > 23 ? this.slowFrames + 1 : 0;
        if (this.slowFrames < 6) return;
        this.slowFrames = 0;
        this.count = Math.max(particles.minimum, Math.floor(this.count / 2));
        this.glowLayers = Math.max(0, this.glowLayers - 1);
      }
    };
  }

  // src/splash/paths.js
  var SVG_NS = "http://www.w3.org/2000/svg";
  function readArtwork(window, xml, selector) {
    const root = new window.DOMParser().parseFromString(xml, "image/svg+xml").documentElement;
    const viewBox = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
    const paths = [...root.querySelectorAll(selector)].map((path) => path.getAttribute("d"));
    if (root.namespaceURI !== SVG_NS || viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0 || !paths.length || paths.some((path) => !path)) {
      throw new Error("Invalid splash artwork");
    }
    return { viewBox, paths };
  }
  function locate(artwork, size, widthRatio) {
    const [left, top, width, height] = artwork.viewBox;
    const scale = size.width * widthRatio / width;
    const bounds = {
      x: (size.width - width * scale) / 2,
      y: (size.height - height * scale) / 2,
      width: width * scale,
      height: height * scale
    };
    return {
      bounds,
      scale,
      x: bounds.x - left * scale,
      y: bounds.y - top * scale
    };
  }
  var distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);
  function flattenStroke(d, location) {
    const tokens = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
    const vertices = [];
    let index = 0;
    let command;
    const readPoint = () => {
      const x = Number(tokens[index++]);
      const y = Number(tokens[index++]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Invalid splash stroke coordinate");
      return { x: location.x + x * location.scale, y: location.y + y * location.scale };
    };
    while (index < tokens.length) {
      if (/^[a-z]$/i.test(tokens[index])) command = tokens[index++];
      if (command === "M" && vertices.length === 0) {
        vertices.push(readPoint());
        command = "L";
      } else if (command === "L") {
        vertices.push(readPoint());
      } else if (command === "C" && vertices.length > 0) {
        const from = vertices.at(-1);
        const first = readPoint();
        const second = readPoint();
        const to = readPoint();
        const length = distance(from, first) + distance(first, second) + distance(second, to);
        const steps = Math.max(1, Math.ceil(length / 2));
        for (let step = 1; step <= steps; step += 1) {
          const t = step / steps;
          const u = 1 - t;
          const a = u ** 3;
          const b = 3 * u * u * t;
          const c = 3 * u * t * t;
          const e = t ** 3;
          vertices.push({
            x: a * from.x + b * first.x + c * second.x + e * to.x,
            y: a * from.y + b * first.y + c * second.y + e * to.y
          });
        }
      } else if (command === "Z" && vertices.length > 0) {
        vertices.push(vertices[0]);
        command = void 0;
      } else {
        throw new Error("Unsupported splash stroke command");
      }
    }
    return vertices;
  }
  function sampleStroke(d, location) {
    const vertices = flattenStroke(d, location);
    const lengths = new Float64Array(vertices.length);
    for (let index = 1; index < vertices.length; index += 1) {
      lengths[index] = lengths[index - 1] + distance(vertices[index - 1], vertices[index]);
    }
    const size = lengths.at(-1);
    if (!Number.isFinite(size) || size <= 0) throw new Error("Empty splash stroke");
    const steps = Math.ceil(size / 2);
    let vertex = 1;
    const points = Array.from({ length: steps + 1 }, (_, index) => {
      const target = size * index / steps;
      while (vertex < vertices.length - 1 && lengths[vertex] < target) vertex += 1;
      const from = vertices[vertex - 1];
      const to = vertices[vertex];
      const span = lengths[vertex] - lengths[vertex - 1];
      const fraction = span === 0 ? 0 : clamp((target - lengths[vertex - 1]) / span);
      return { x: mix(from.x, to.x, fraction), y: mix(from.y, to.y, fraction) };
    });
    const weights = new Float32Array(points.length);
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[Math.max(0, index - 4)];
      const current = points[index];
      const next = points[Math.min(steps, index + 4)];
      const incoming = Math.atan2(current.y - previous.y, current.x - previous.x);
      const outgoing = Math.atan2(next.y - current.y, next.x - current.x);
      const turn = 1 - Math.cos(outgoing - incoming);
      weights[index] = weights[index - 1] + 1 + (index === steps ? 0 : 2.4 * turn);
    }
    return { points, size, weights, cost: weights[steps] * size / steps };
  }
  function pointAt(stroke, index) {
    const from = stroke.points[Math.floor(index)];
    const to = stroke.points[Math.ceil(index)];
    const fraction = index % 1;
    return { x: mix(from.x, to.x, fraction), y: mix(from.y, to.y, fraction) };
  }
  function timeToIndex(stroke, progress) {
    const weights = stroke.weights;
    const target = weights[weights.length - 1] * smooth(progress);
    let start2 = 0;
    let end = weights.length - 1;
    while (end - start2 > 1) {
      const middle = start2 + end >> 1;
      if (weights[middle] <= target) start2 = middle;
      else end = middle;
    }
    return start2 + clamp((target - weights[start2]) / (weights[end] - weights[start2]));
  }
  function strokePath(stroke, from = 0, to = stroke.points.length - 1, path = new Path2D()) {
    const start2 = pointAt(stroke, from);
    path.moveTo(start2.x, start2.y);
    for (let index = Math.floor(from) + 1; index < to; index += 1) {
      const point = stroke.points[index];
      path.lineTo(point.x, point.y);
    }
    const end = pointAt(stroke, to);
    path.lineTo(end.x, end.y);
    return path;
  }
  function createInk(strokes, liftRatio) {
    const total = strokes.reduce((sum, stroke) => sum + stroke.cost, 0);
    const lift = total * liftRatio;
    const duration = total + lift * (strokes.length - 1);
    const whole = new Path2D();
    for (const stroke of strokes) strokePath(stroke, 0, stroke.points.length - 1, whole);
    return {
      whole,
      at(progress) {
        const path = new Path2D();
        let remaining = duration * progress;
        for (const stroke of strokes) {
          if (remaining < 0) return { path };
          if (remaining < stroke.cost) {
            const index = timeToIndex(stroke, remaining / stroke.cost);
            strokePath(stroke, 0, index, path);
            return { path, head: pointAt(stroke, index), stroke, index };
          }
          strokePath(stroke, 0, stroke.points.length - 1, path);
          remaining -= stroke.cost + lift;
        }
        return { path };
      },
      cursorAt(progress) {
        let remaining = duration * progress;
        for (const stroke of strokes) {
          if (remaining < 0) return {};
          if (remaining < stroke.cost) {
            const index = timeToIndex(stroke, remaining / stroke.cost);
            return { head: pointAt(stroke, index), stroke, index };
          }
          remaining -= stroke.cost + lift;
        }
        return {};
      }
    };
  }
  function distribute(strokes, count) {
    const length = strokes.reduce((sum, stroke) => sum + stroke.size, 0);
    let offset = 0;
    let strokeIndex = 0;
    return Array.from({ length: count }, (_, index) => {
      const distance2 = length * (index + 0.5) / count;
      while (offset + strokes[strokeIndex].size < distance2) {
        offset += strokes[strokeIndex].size;
        strokeIndex += 1;
      }
      const stroke = strokes[strokeIndex];
      return pointAt(stroke, (stroke.points.length - 1) * (distance2 - offset) / stroke.size);
    });
  }

  // src/splash/glow.js
  function inkGradient(ctx, bounds, colors) {
    const gradient = ctx.createLinearGradient(
      bounds.x,
      bounds.y + bounds.height * 0.65,
      bounds.x + bounds.width,
      bounds.y + bounds.height * 0.35
    );
    gradient.addColorStop(0, "#7295ff");
    gradient.addColorStop(0.32, colors.light);
    gradient.addColorStop(0.68, colors.highlight);
    gradient.addColorStop(1, "#9ab4ff");
    return gradient;
  }
  function flare(ctx, x, y, radius, colors) {
    const halo = ctx.createRadialGradient(x, y, 0, x, y, radius);
    halo.addColorStop(0, "#ffffff");
    halo.addColorStop(0.055, colors.highlight);
    halo.addColorStop(0.14, colors.light + "a8");
    halo.addColorStop(0.32, colors.brand + "44");
    halo.addColorStop(0.62, colors.brand + "12");
    halo.addColorStop(1, colors.brand + "00");
    ctx.fillStyle = halo;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    const w = Math.max(0.55, radius * 0.032);
    const rx = radius * 1.28;
    const ry = radius * 0.62;
    const star = new Path2D();
    star.moveTo(x - rx, y);
    star.bezierCurveTo(x - w, y - w * 0.35, x - w * 0.35, y - w, x, y - ry);
    star.bezierCurveTo(x + w * 0.35, y - w, x + w, y - w * 0.35, x + rx, y);
    star.bezierCurveTo(x + w, y + w * 0.35, x + w * 0.35, y + w, x, y + ry);
    star.bezierCurveTo(x - w * 0.35, y + w, x - w, y + w * 0.35, x - rx, y);
    ctx.fillStyle = "#f8fdff";
    ctx.fill(star);
    const d = radius * 0.24;
    const dw = Math.max(0.35, radius * 0.018);
    const spark = new Path2D();
    spark.moveTo(x - d, y - d);
    spark.bezierCurveTo(x, y - dw, x - dw, y, x + d, y - d);
    spark.bezierCurveTo(x + dw, y, x, y - dw, x + d, y + d);
    spark.bezierCurveTo(x, y + dw, x + dw, y, x - d, y + d);
    spark.bezierCurveTo(x - dw, y, x, y + dw, x - d, y - d);
    ctx.save();
    ctx.globalAlpha *= 0.28;
    ctx.fillStyle = colors.highlight;
    ctx.fill(spark);
    ctx.restore();
  }
  function drawTip(ctx, ink, width, colors) {
    if (!ink.head) return;
    const { head, stroke, index } = ink;
    ctx.save();
    ctx.lineCap = "round";
    const trail = (stroke.points.length - 1) * 0.06;
    const baseAlpha = ctx.globalAlpha;
    for (let section = 0; section < 5; section += 1) {
      const from = Math.max(0, index - trail * (5 - section) / 5);
      const to = Math.max(0, index - trail * (4 - section) / 5);
      if (from === to) continue;
      const t = section / 4;
      ctx.strokeStyle = section >= 3 ? colors.highlight : colors.light;
      ctx.globalAlpha = baseAlpha * (0.09 + t ** 1.35 * 0.56);
      ctx.lineWidth = width * (1 + section * 0.14);
      ctx.stroke(strokePath(stroke, from, to));
    }
    ctx.globalAlpha = baseAlpha;
    flare(ctx, head.x, head.y, width * 9.6, colors);
    ctx.restore();
  }

  // src/splash/signature.js
  function createSignature(document2, artwork, config) {
    const location = locate(artwork, config.logicalSize, 0.6);
    const strokes = artwork.paths.map((path) => sampleStroke(path, location));
    const ink = createInk(strokes, 0.024);
    const width = 5.4;
    const { bounds } = location;
    const padding = 12 + 3 * config.glow.largeRadiusPx;
    const tile = {
      x: bounds.x - padding,
      y: bounds.y - padding,
      width: bounds.width + padding * 2,
      height: bounds.height + padding * 2
    };
    let cache;
    let cacheScale;
    let cacheLayers;
    function paint(ctx, path, quality) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = "round";
      if (quality.glowLayers) {
        ctx.strokeStyle = config.colors.brand + "36";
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
          cache = document2.createElement("canvas");
          cache.width = Math.ceil(tile.width * scale);
          cache.height = Math.ceil(tile.height * scale);
          const cached = cache.getContext("2d");
          if (!cached) throw new Error("Signature cache unavailable");
          cached.setTransform(scale, 0, 0, scale, -tile.x * scale, -tile.y * scale);
          paint(cached, ink.whole, quality);
          cacheScale = scale;
          cacheLayers = quality.glowLayers;
        }
        ctx.drawImage(cache, tile.x, tile.y, cache.width / scale, cache.height / scale);
      }
    };
  }

  // src/splash/whale.js
  var BASE_OUTLINE_ALPHA = 0.58;
  var OUTLINE_END_ALPHA = 0.78;
  function createWhale(document2, artwork, config) {
    const widthRatio = config.whale?.widthRatio ?? 0.205;
    const fillMode = config.whale?.fillMode ?? "radial";
    const location = locate(artwork, config.logicalSize, widthRatio);
    const { bounds } = location;
    const contours = artwork.paths[0].match(/M[^M]+/g);
    if (contours?.length !== 4) throw new Error("Unexpected official whale contours");
    const paths = contours.map((d) => sampleStroke(d, location));
    const strokes = paths.filter((_, index) => index !== 2);
    const eyeRim = paths[2].points;
    const opposite = eyeRim[Math.floor(eyeRim.length / 2)];
    const eyeX = (eyeRim[0].x + opposite.x) / 2;
    const eyeY = (eyeRim[0].y + opposite.y) / 2;
    const ink = createInk(strokes, 0.012);
    const fill = new Path2D();
    fill.addPath(
      new Path2D(artwork.paths[0]),
      new DOMMatrix([location.scale, 0, 0, location.scale, location.x, location.y])
    );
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
      height: bounds.height + padding * 2
    };
    let staticCache;
    let cacheScale;
    let cacheLayers;
    const dirX = 0.96;
    const dirY = -0.28;
    const cornerProjs = [
      bounds.x * dirX + bounds.y * dirY,
      (bounds.x + bounds.width) * dirX + bounds.y * dirY,
      bounds.x * dirX + (bounds.y + bounds.height) * dirY,
      (bounds.x + bounds.width) * dirX + (bounds.y + bounds.height) * dirY
    ];
    const minProj = Math.min(...cornerProjs);
    const maxProj = Math.max(...cornerProjs);
    const feather = bounds.width * 0.72;
    const auraRx = bounds.width * 0.5 + padding - 6;
    const auraRy = bounds.height * 0.5 + padding - 6;
    function paintAura(ctx, alpha) {
      if (alpha <= 1e-3) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx, cy);
      ctx.scale(auraRx / auraRy, 1);
      const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, auraRy);
      aura.addColorStop(0, "#4d78ff38");
      aura.addColorStop(0.38, "#3b6dff1e");
      aura.addColorStop(0.72, "#1a42b80a");
      aura.addColorStop(1, "#0b246100");
      ctx.fillStyle = aura;
      ctx.fillRect(-auraRy, -auraRy, auraRy * 2, auraRy * 2);
      ctx.restore();
    }
    function caption(ctx, opacity) {
      if (opacity <= 1e-3) return;
      const eased = smooth(opacity);
      const ruleY = cy + bounds.height * 0.5 + 48;
      const ruleHalf = 54 * eased;
      ctx.save();
      if (ruleHalf > 1) {
        const rule = ctx.createLinearGradient(cx - ruleHalf, ruleY, cx + ruleHalf, ruleY);
        rule.addColorStop(0, colors.light + "00");
        rule.addColorStop(0.5, colors.light + "b8");
        rule.addColorStop(1, colors.light + "00");
        ctx.globalAlpha = eased * 0.82;
        ctx.fillStyle = rule;
        ctx.fillRect(cx - ruleHalf, ruleY, ruleHalf * 2, 1.4);
      }
      ctx.globalAlpha = eased * 0.88;
      ctx.fillStyle = "#e0f1ff";
      ctx.font = '500 22px "Segoe UI", "Inter", system-ui, sans-serif';
      ctx.letterSpacing = "9px";
      ctx.textAlign = "center";
      ctx.fillText("DEEPSEEK HARNESS", cx + 4.5, ruleY + 46 + (1 - eased) * 10);
      ctx.restore();
    }
    function drawBaseOutline(ctx, alpha) {
      if (alpha <= 1e-3) return;
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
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
      ctx.fill(fill, "nonzero");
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
        if (env <= 1e-3) return;
        const cursor = ink.cursorAt(progress);
        if (!cursor.head) return;
        const { stroke, index } = cursor;
        const span = Math.max(8, (stroke.points.length - 1) * 0.14);
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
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
          if (fillMode === "linear") {
            const headProj = minProj + (maxProj - minProj + feather) * p;
            const tailProj = headProj - feather;
            light = ctx.createLinearGradient(tailProj * dirX, tailProj * dirY, headProj * dirX, headProj * dirY);
            light.addColorStop(0, colors.brand);
            light.addColorStop(0.36, "#5284ff");
            light.addColorStop(0.58, "#78ccff");
            light.addColorStop(0.72, "#c8eeff");
            light.addColorStop(0.86, "#70b6ff44");
            light.addColorStop(1, colors.brand + "00");
          } else {
            const radius = reach * p;
            light = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
            light.addColorStop(0, colors.brand);
            light.addColorStop(0.8, colors.brand);
            light.addColorStop(1, colors.brand + "00");
          }
          ctx.fillStyle = light;
          ctx.fill(fill, "nonzero");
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
            staticCache = document2.createElement("canvas");
            staticCache.width = Math.max(1, Math.ceil(tile.width * scale));
            staticCache.height = Math.max(1, Math.ceil(tile.height * scale));
            const cached = staticCache.getContext("2d");
            if (!cached) throw new Error("Whale cache unavailable");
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
        ctx.fill(fill, "nonzero");
        ctx.shadowBlur = 0;
        ctx.globalAlpha = pulse * config.glow.pulseOpacity;
        ctx.fillStyle = colors.light;
        ctx.fill(fill, "nonzero");
        ctx.restore();
      }
    };
  }

  // src/splash/particles.js
  var PAIR_START_ANGLE = 5.401794;
  var PAIR_DIRECTION = -1;
  var DOWNGRADE_FADE_MS = 100;
  function randomSequence() {
    let seed = 26277;
    return () => {
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      return seed / 4294967296;
    };
  }
  function makeSprites(document2, colors) {
    const image = document2.createElement("canvas");
    image.width = colors.length * 32;
    image.height = 32;
    const ctx = image.getContext("2d");
    if (!ctx) throw new Error("Particle cache unavailable");
    colors.forEach((color, i) => {
      const x = 16 + i * 32;
      const glow = ctx.createRadialGradient(x, 16, 0, x, 16, 16);
      glow.addColorStop(0, "#ffffff");
      glow.addColorStop(0.25, color);
      glow.addColorStop(0.54, color + "66");
      glow.addColorStop(1, color + "00");
      ctx.fillStyle = glow;
      ctx.fillRect(x - 16, 0, 32, 32);
    });
    return image;
  }
  function splitParticleCounts(total) {
    const converge = Math.round(total * 5 / 8);
    return { converge, dissipate: total - converge };
  }
  function nestOrder(items) {
    if (items.length <= 2) return items.slice();
    const evens = [];
    const odds = [];
    for (let index = 0; index < items.length; index += 1) {
      (index % 2 === 0 ? evens : odds).push(items[index]);
    }
    return [...nestOrder(evens), ...nestOrder(odds)];
  }
  function pairConverging(sources, targets, center, startAngle = PAIR_START_ANGLE, direction = PAIR_DIRECTION) {
    const orderedSources = sources.map((point, index) => ({ ...point, u: index / Math.max(1, sources.length - 1), origIndex: index })).sort((a, b) => a.x - b.x || a.y - b.y || a.origIndex - b.origIndex);
    const twoPi = 2 * Math.PI;
    const orderedTargets = targets.map((point, index) => {
      const raw = Math.atan2(point.y - center.y, point.x - center.x);
      const angle = (direction * (raw - startAngle) % twoPi + twoPi) % twoPi;
      return { x: point.x, y: point.y, angle, origIndex: index };
    }).sort((a, b) => a.angle - b.angle || a.origIndex - b.origIndex);
    return orderedSources.map((source, index) => ({ source, target: orderedTargets[index] }));
  }
  function createParticles(document2, signature, whale, config) {
    const count = config.particles.count;
    const radiusScale = config.particles.radiusScale ?? 1;
    const motionOffset = Boolean(config.particles.motionOffset);
    const { converge: convergeCount, dissipate: dissipateCount } = splitParticleCounts(count);
    const convergeSources = distribute(signature.strokes, convergeCount);
    const convergeTargets = distribute(whale.strokes, convergeCount);
    const dissipateSources = dissipateCount > 0 ? distribute(signature.strokes, dissipateCount) : [];
    const center = {
      x: whale.bounds.x + whale.bounds.width / 2,
      y: whale.bounds.y + whale.bounds.height / 2
    };
    const paired = pairConverging(convergeSources, convergeTargets, center);
    const random = randomSequence();
    const colors = ["#799eff", config.colors.light, config.colors.highlight];
    const sprites = makeSprites(document2, colors);
    const { x: sigX, width: sigWidth } = signature.bounds;
    const colorFor = (point) => Math.min(2, Math.floor(clamp((point.x - sigX) / sigWidth) * 3));
    const rawConverge = paired.map(({ source, target }) => {
      const dx = (random() - 0.5) * 95;
      const dy = (random() - 0.5) * 100;
      const delay = random() * 0.17;
      const radius = (1.6 + random() * 3.3) * radiusScale;
      const alpha = 0.27 + random() * 0.65;
      const lateral = (random() - 0.5) * 100;
      return { source, target, sprite: colorFor(source), dx, dy, delay, radius, alpha, u: source.u, lateral };
    });
    const rawDissipate = dissipateSources.map((source, index) => ({
      source,
      target: void 0,
      sprite: colorFor(source),
      dx: (random() - 0.5) * 370,
      dy: (random() - 0.55) * 460,
      delay: random() * 0.17,
      radius: (1.6 + random() * 3.3) * radiusScale,
      alpha: 0.27 + random() * 0.65,
      u: index / Math.max(1, dissipateSources.length - 1),
      lateral: 0
    }));
    const convergeParticles = nestOrder(rawConverge);
    const dissipateParticles = nestOrder(rawDissipate);
    const transitionMs = config.durationMs.transition || 1200;
    let activeKeep;
    const fadingRanges = [];
    function drawRange(ctx, list, from, to, progress, scatter, drip, opacity, fade) {
      if (fade <= 1e-3) return;
      for (let index = from; index < to; index += 1) {
        const p = list[index];
        let x = p.source.x + scatter * p.dx;
        let y = p.source.y + scatter * p.dy;
        let alpha = (1 - smooth((progress - 0.25) / 0.75)) * p.alpha;
        if (p.target) {
          let converge;
          if (motionOffset) {
            const start2 = 0.24 + p.delay * 0.5 + p.u * 0.16;
            converge = smooth((progress - start2) / (1 - start2));
          } else {
            converge = smooth((progress - 0.26 - p.delay) / (0.74 - p.delay));
          }
          if (motionOffset) {
            const sweep = smooth((progress - p.delay) / 0.68);
            const arm = (x - center.x) / sigWidth;
            y += sweep * (arm * 545 + p.lateral);
            x += sweep * (center.y - y) * 0.42;
          }
          x = mix(x, p.target.x, converge);
          y = mix(y, p.target.y, converge);
          alpha = mix(p.alpha * (1 - 0.15 * scatter), p.alpha * 0.92, converge);
        }
        const effectiveAlpha = drip * alpha * opacity * fade;
        if (effectiveAlpha <= 1e-3) continue;
        const radius = p.radius * (1 + 0.65 * scatter);
        ctx.globalAlpha = effectiveAlpha;
        if (p.radius > 4 * radiusScale) {
          ctx.drawImage(sprites, p.sprite * 32, 0, 32, 32, x - radius, y - radius, radius * 2, radius * 2);
        } else {
          const size = radius * 0.72;
          ctx.fillStyle = colors[p.sprite];
          ctx.fillRect(x - size / 2, y - size / 2, size, size);
        }
      }
    }
    return (ctx, progress, opacity, quality) => {
      const scatter = 1 - (1 - clamp(progress / 0.66)) ** 2;
      const drip = smooth(progress / 0.16);
      const requestedKeep = Math.min(count, quality.count);
      const tMs = progress * transitionMs;
      if (activeKeep === void 0) {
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
      if (opacity <= 1e-3 || drip <= 1e-3) return;
      const activeCounts = splitParticleCounts(activeKeep);
      ctx.save();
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

  // src/splash/tide.js
  var WIDTH = 1920;
  var HEIGHT = 1080;
  var WATER = 625;
  function wake(ctx, bounds, progress, colors) {
    const alpha = smooth(progress / 0.28) * smooth((1 - progress) / 0.36);
    if (alpha <= 1e-3) return;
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
      trail.addColorStop(0, colors.brand + "00");
      trail.addColorStop(0.6, colors.light + "60");
      trail.addColorStop(1, colors.highlight);
      ctx.strokeStyle = trail;
      for (let i = 0; i < 4; i++) {
        const path = new Path2D();
        const spread = Math.sin(i * 9) * 26;
        path.moveTo(x, y);
        for (let j = 1; j <= 32; j++) {
          const t = j / 32;
          const a = turn - t * 1.95;
          path.lineTo(
            cx + side * (radius + t * (68 + spread)) * Math.cos(a),
            cy + side * (height + t * spread * 1.9) * Math.sin(a)
          );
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
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      return seed / 4294967296;
    };
    const invRoot = 1 / Math.sqrt(aspect);
    for (let i = 0; i < 2100; i++) {
      const x = random() * WIDTH;
      const ridge = 665 - x * 0.34 + 35 * Math.sin(x * 8e-3);
      const level = i < 580 ? random() * WATER : ridge + (random() + random() - 1) * 184;
      if (level < 0 || level > WATER) continue;
      const y = level / aspect;
      const edge = smooth(Math.abs(x - WIDTH / 2) / 620);
      const r = (0.6 + (i < 580 ? 2.25 : 1.05) * random() ** 7) * invRoot;
      const alpha = (0.14 + 0.76 * random()) * (0.26 + 0.74 * edge) * smooth((WATER - level) / 135);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = i % 3 ? "#dff6ff" : "#86a7ff";
      if (r > 2.35 * invRoot) {
        const size = r * 5.6;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, size);
        glow.addColorStop(0, i % 3 ? "#f4fcff" : "#c0d5ff");
        glow.addColorStop(0.11, "#a9e6ffbb");
        glow.addColorStop(0.28, "#5bb4ff42");
        glow.addColorStop(0.58, "#2b7eff14");
        glow.addColorStop(1, "#246bff00");
        ctx.fillStyle = glow;
        ctx.fillRect(x - size, y - size, size * 2, size * 2);
      } else {
        ctx.fillRect(x, y, r, r);
      }
    }
    ctx.restore();
  }
  function swell(ctx, seconds, surge, count, ink, aspect) {
    ctx.clearRect(0, WATER, WIDTH, HEIGHT - WATER);
    const time = seconds * 0.76;
    const ampScale = Math.min(1, 0.45 + 0.55 * aspect);
    const light = ctx.createRadialGradient(960, 868, 0, 960, 868, 480);
    light.addColorStop(0, "#9ffaffcc");
    light.addColorStop(0.22, "#4ba6ff7a");
    light.addColorStop(0.5, "#2068ff2c");
    light.addColorStop(0.78, "#103ea80a");
    light.addColorStop(1, "#0b246100");
    ctx.save();
    ctx.translate(0, 868 * 0.66);
    ctx.scale(1, 0.34);
    ctx.globalAlpha = 0.46 + 0.42 * surge;
    ctx.fillStyle = light;
    ctx.fillRect(480, 388, 960, 960);
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.fillStyle = "#c8f6ff";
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
      const start2 = y - (50 - 96 * Math.sin(phase + 0.5)) * ampScale;
      const end = y - (48 - 95 * Math.cos(phase)) * ampScale;
      path.moveTo(-15, start2);
      path.bezierCurveTo(x0, y - 280 * ampScale * crest, middle - 310, y - slope, middle, y);
      path.bezierCurveTo(middle + 310, y + slope, x1, y - 315 * ampScale * wing, 1935, end);
      ctx.lineWidth = i % 9 === 0 ? 1.65 : 0.92;
      ctx.globalAlpha = (0.14 + 0.24 * crest + surge * 0.14) * (1 - smooth((z - 0.38) / 0.62));
      ctx.stroke(path);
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
      if (z > 0.68) continue;
      for (let j = 0; j < 12; j++) {
        const n = i * 12 + j;
        const t = n * 0.618034 % 1;
        const u = 1 - t;
        const a = u * u * u;
        const b = 3 * u * u * t;
        const c = 3 * u * t * t;
        const d = t * t * t;
        const px = j % 2 ? -15 * a + x0 * b + (middle - 310) * c + middle * d : middle * a + (middle + 310) * b + x1 * c + 1935 * d;
        const py = j % 2 ? start2 * a + (y - 280 * ampScale * crest) * b + (y - slope) * c + y * d : y * a + (y + slope) * b + (y - 315 * ampScale * wing) * c + end * d;
        const glint = 0.5 + 0.5 * Math.cos(n * 46 + time * 4);
        const size = (0.85 + 2.15 * glint ** 4) / Math.sqrt(aspect);
        const height = size * aspect;
        ctx.globalAlpha = (0.18 + glint * 0.72) * (1 - z);
        ctx.fillRect(px - size * 0.5, (n % 5 === 0 ? py - 24 * ampScale * glint : py) - height * 0.5, size, height);
      }
    }
    ctx.globalAlpha = 1;
  }
  function createTide(layer, durations) {
    const sea = layer.ownerDocument.createElement("canvas");
    Object.assign(sea.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
    layer.append(sea);
    const ctx = sea.getContext("2d");
    if (!ctx) throw new Error("Sea canvas unavailable");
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
        aspect = w / WIDTH / (h / HEIGHT);
        ctx.setTransform(w / WIDTH, 0, 0, h / HEIGHT, 0, 0);
        sky(ctx, aspect);
        ink = ctx.createLinearGradient(0, 0, WIDTH, 0);
        ink.addColorStop(0, "#3253e6");
        ink.addColorStop(0.16, "#08bfff");
        ink.addColorStop(0.5, "#96f8ff");
        ink.addColorStop(0.8, "#6382ff");
        ink.addColorStop(1, "#6e52eb");
      } else if (elapsed < next) return;
      const surge = Math.exp(-(((elapsed - arrival) / 620) ** 2));
      const low = quality.glowLayers === 0;
      swell(ctx, elapsed / 1e3, surge, low ? 24 : 43, ink, aspect);
      next = elapsed + (low ? 48 : 30);
    };
  }

  // src/splash/index.js
  var import_meta = {};
  var ASSET_LOAD_TIMEOUT_MS = 2400;
  async function loadAssets(window, signal) {
    async function read2(name, type) {
      const response = await window.fetch(new URL("../assets/" + name, import_meta.url), { signal });
      if (!response.ok) throw new Error("Could not load splash asset " + name);
      return response[type]();
    }
    const [defaults, signature, whale] = await Promise.all([
      read2("config.json", "json"),
      read2("signature.svg", "text"),
      read2("whale.svg", "text")
    ]);
    return { defaults, signature, whale };
  }
  function resolveConfig(defaults, overrides) {
    const config = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, { ...value, ...overrides?.[key] }]));
    if (overrides?.whale) config.whale = { ...overrides.whale };
    const nonnegative = (value) => Number.isFinite(value) && value >= 0;
    if (!["width", "height"].every((key) => Number.isFinite(config.logicalSize[key]) && config.logicalSize[key] > 0) || !Object.values(config.durationMs).every(nonnegative) || !Object.values(config.glow).every(nonnegative) || !Object.values(config.colors).every((color) => /^#[\da-f]{6}$/i.test(color)) || !Number.isSafeInteger(config.particles.count) || !Number.isSafeInteger(config.particles.minimum) || config.particles.minimum < 1 || config.particles.count < config.particles.minimum || config.particles.radiusScale !== void 0 && (!Number.isFinite(config.particles.radiusScale) || config.particles.radiusScale <= 0) || config.particles.motionOffset !== void 0 && typeof config.particles.motionOffset !== "boolean" || config.whale?.widthRatio !== void 0 && (!Number.isFinite(config.whale.widthRatio) || config.whale.widthRatio <= 0 || config.whale.widthRatio > 1) || config.whale?.fillMode !== void 0 && config.whale.fillMode !== "radial" && config.whale.fillMode !== "linear" || config.whale?.pulseMode !== void 0 && config.whale.pulseMode !== "static" && config.whale.pulseMode !== "faint") {
      throw new Error("Invalid splash configuration");
    }
    return config;
  }
  function createScene(document2, asset, config, reduced) {
    const window = document2.defaultView;
    const whale = createWhale(document2, readArtwork(window, asset.whale, "path"), config);
    const quality = createQuality(config.particles);
    const { width, height } = config.logicalSize;
    if (reduced) {
      return {
        duration: config.durationMs.reducedMotion,
        quality,
        draw(ctx, elapsed, scale) {
          ctx.clearRect(0, 0, width, height);
          const progress = elapsed / config.durationMs.reducedMotion;
          ctx.globalAlpha = progress < 0.34 ? smooth(progress / 0.34) : 1;
          whale.full(ctx, 0, scale, quality, true);
          return progress > 0.62 ? smooth((1 - progress) / 0.38) : 1;
        }
      };
    }
    const signature = createSignature(document2, readArtwork(window, asset.signature, 'path[id^="signature-"]'), config);
    let particles;
    let retained;
    const timeline = createTimeline(config.durationMs);
    return {
      duration: timeline.duration,
      quality,
      draw(ctx, elapsed, scale, resized) {
        const { name, progress } = timeline.at(elapsed);
        const still = name === "hold" || name === "fade" || name === "whalePulse" && config.whale?.pulseMode !== "faint";
        const key = name === "fade" ? "whalePulse" : name;
        if (!resized && retained === key) return name === "fade" ? 1 - smooth(progress) : 1;
        retained = still ? key : void 0;
        ctx.clearRect(0, 0, width, height);
        const d = config.durationMs;
        const orbit = (elapsed - d.signature - d.hold) / (d.transition + d.whaleOutline);
        if (orbit > 0 && orbit < 1) wake(ctx, whale.bounds, orbit, config.colors);
        switch (name) {
          case "signature":
            signature.write(ctx, Math.max(0, (progress - 0.14) / 0.86), quality);
            break;
          case "hold":
            ctx.globalAlpha = 1;
            signature.hold(ctx, scale, quality);
            break;
          case "transition": {
            ctx.globalAlpha = 1 - smooth(progress / 0.48);
            if (ctx.globalAlpha > 0) signature.hold(ctx, scale, quality);
            particles ??= createParticles(document2, signature, whale, config);
            const handoff = smooth((progress - 0.8) / 0.2);
            if (handoff > 1e-3) whale.baseOutline(ctx, handoff * whale.baseOutlineAlpha);
            if (1 - handoff > 1e-3) {
              ctx.globalAlpha = 1;
              particles(ctx, progress, 1 - handoff, quality);
            }
            break;
          }
          case "whaleOutline":
            whale.outline(ctx, progress, scale, quality);
            break;
          case "whaleFill":
            whale.reveal(ctx, progress, scale, quality);
            break;
          case "whalePulse": {
            const pulse = config.whale?.pulseMode === "faint" ? Math.sin(progress * Math.PI) ** 2 / 3 : 0;
            whale.full(ctx, pulse, scale, quality);
            break;
          }
          case "fade":
            whale.full(ctx, 0, scale, quality);
            return 1 - smooth(progress);
        }
        return 1;
      }
    };
  }
  function playSplash(container, { config, onSkip, onDone, onStart, signal, assets, waitForStart } = {}) {
    const document2 = container.ownerDocument;
    const window = document2.defaultView;
    const lifetime = new AbortController();
    const preparation = new AbortController();
    const { promise, resolve } = Promise.withResolvers();
    const layer = document2.createElement("div");
    const canvas = document2.createElement("canvas");
    const initialBackground = config?.colors?.background ?? assets?.defaults?.colors?.background ?? "#0A0A0F";
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, {
      position: "absolute",
      inset: "0",
      zIndex: "2147483647",
      overflow: "hidden",
      background: initialBackground,
      opacity: "1",
      pointerEvents: "auto",
      touchAction: "none"
    });
    Object.assign(canvas.style, {
      position: "absolute",
      left: "50%",
      top: "45%",
      transform: "translate(-50%, -50%)",
      zIndex: "1"
    });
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
        console.warn("Startup animation callback failed", error);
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
      const outcome = error === void 0 ? { reason } : { reason, error };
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
      if (currentOpacity <= 1e-3) {
        notify(onSkip, { reason: "skipped" });
        finish("skipped");
        return;
      }
      const ms = liveConfig?.durationMs.skipFade ?? assets?.defaults.durationMs.skipFade ?? 300;
      const fadeMs = Math.max(1, Math.round(ms * currentOpacity));
      layer.style.opacity = String(currentOpacity);
      void layer.offsetWidth;
      layer.style.transition = `opacity ${fadeMs}ms ease-out`;
      layer.style.opacity = "0";
      currentOpacity = 0;
      timer = window.setTimeout(() => finish("skipped"), fadeMs);
      notify(onSkip, { reason: "skipped" });
    }
    async function start2() {
      if (signal?.aborted) {
        finish("aborted");
        return;
      }
      const listener = { signal: lifetime.signal, capture: true };
      signal?.addEventListener("abort", () => finish("aborted"), listener);
      window.addEventListener("keydown", skip, listener);
      window.addEventListener("pointerdown", skip, listener);
      container.append(layer);
      timer = window.setTimeout(() => finish("error", new Error("Splash assets timed out")), ASSET_LOAD_TIMEOUT_MS);
      const resource = assets ?? await loadAssets(window, preparation.signal);
      if (finished || skipping) return;
      window.clearTimeout(timer);
      liveConfig = resolveConfig(resource.defaults, config);
      const { logicalSize, colors } = liveConfig;
      layer.style.background = `radial-gradient(ellipse 68% 30% at 50% 85%, #1274ee56 0%, #0e4db828 42%, #071e560a 74%, transparent 100%),
      radial-gradient(ellipse 72% 54% at 50% 66%, ${colors.backgroundCenter}b8 0%, ${colors.backgroundCenter}52 52%, transparent 100%),
      radial-gradient(ellipse 38% 52% at 88% 48%, #3e2ea83b 0%, #1e165c14 54%, transparent 100%),
      radial-gradient(ellipse 40% 44% at 10% 64%, #0a6ca23b 0%, #06345c14 54%, transparent 100%),
      radial-gradient(ellipse 84% 72% at 50% 38%, #071430 0%, #03091a 52%, ${colors.background} 96%)`;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) canvas.style.top = "50%";
      if (waitForStart) {
        const dawn = document2.createElement("div");
        Object.assign(dawn.style, {
          position: "absolute",
          left: "0",
          right: "0",
          top: "74%",
          height: "1px",
          background: "linear-gradient(90deg, transparent 0%, #2a8dff40 18%, #7be8ffcc 46%, #eefbff 50%, #7be8ffcc 54%, #2a8dff40 82%, transparent 100%)",
          boxShadow: "0 0 28px 6px #2d9cff66, 0 0 72px 22px #1468e642",
          transformOrigin: "center center"
        });
        layer.append(dawn);
        if (!reduced) {
          dawn.animate?.(
            [
              { transform: "scaleX(0.08)", opacity: 0.25 },
              { transform: "scaleX(1)", opacity: 1 }
            ],
            { duration: 1600, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
          );
        }
        await waitForStart(preparation.signal);
        if (finished || skipping) return;
        dawn.remove();
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D unavailable");
      const scene = createScene(document2, resource, liveConfig, reduced);
      const tide = reduced ? null : createTide(layer, liveConfig.durationMs);
      timer = window.setTimeout(() => finish("error", new Error("Splash rendering timed out")), scene.duration + 900);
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
        frameTimer = window.setTimeout(advance, 34);
      }
      const draw = (now) => {
        try {
          const width = layer.clientWidth;
          const height = layer.clientHeight;
          const dpr = window.devicePixelRatio;
          if (!width || !height) {
            scheduleFrame();
            return;
          }
          const resized = width !== cssWidth || height !== cssHeight || dpr !== pixelRatio;
          if (resized) {
            [cssWidth, cssHeight, pixelRatio] = [width, height, dpr];
            const fit = Math.min(width / logicalSize.width, height / logicalSize.height) * (1 + 0.18 * smooth((1.3 - width / height) / 0.55));
            const tileWidth = logicalSize.width * fit * 0.82;
            const tileHeight = logicalSize.height * fit * 0.74;
            const ratio = Math.min(dpr, 1600 / tileWidth, 880 / tileHeight);
            canvas.style.width = tileWidth + "px";
            canvas.style.height = tileHeight + "px";
            canvas.width = Math.max(1, Math.round(tileWidth * ratio));
            canvas.height = Math.max(1, Math.round(tileHeight * ratio));
            scale = fit * ratio;
            originX = (canvas.width - logicalSize.width * scale) / 2;
            originY = (canvas.height - logicalSize.height * scale) / 2;
          }
          startTime ??= now;
          const elapsed = now - startTime;
          if (elapsed >= scene.duration) {
            finish("played");
            return;
          }
          if (previous !== void 0) scene.quality.observe(now - previous);
          if (!reduced && canvas.style.opacity !== "1") {
            canvas.style.opacity = elapsed < 400 ? String(smooth(elapsed / 400)) : "1";
          }
          ctx.setTransform(scale, 0, 0, scale, originX, originY);
          ctx.globalAlpha = 1;
          currentOpacity = scene.draw(ctx, elapsed, scale, resized);
          tide?.(elapsed, width, height, dpr, scene.quality);
          if (currentOpacity !== 1) layer.style.opacity = String(currentOpacity);
          if (previous === void 0) notify(onStart, { durationMs: scene.duration, reducedMotion: reduced });
          previous = now;
          if (!finished && !skipping) scheduleFrame();
        } catch (error) {
          finish("error", error);
        }
      };
      draw(window.performance.now());
    }
    void start2().catch((error) => {
      if (!skipping) finish("error", error);
    });
    return promise;
  }

  // assets/config.json
  var config_default = {
    logicalSize: { width: 1920, height: 1080 },
    colors: {
      background: "#01030C",
      backgroundCenter: "#0B2461",
      brand: "#4D6BFE",
      light: "#80DFFF",
      highlight: "#F3FBFF"
    },
    durationMs: {
      signature: 2700,
      hold: 450,
      transition: 1350,
      whaleOutline: 950,
      whaleFill: 800,
      whalePulse: 600,
      fade: 350,
      skipFade: 300,
      reducedMotion: 700
    },
    glow: {
      smallRadiusPx: 4,
      largeRadiusPx: 16,
      smallOpacity: 0.54,
      largeOpacity: 0.19,
      pulseOpacity: 0.24
    },
    particles: {
      count: 1024,
      minimum: 512,
      radiusScale: 0.85,
      motionOffset: true
    },
    whale: {
      widthRatio: 0.24,
      fillMode: "linear",
      pulseMode: "static"
    }
  };

  // assets/signature.svg
  var signature_default = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="55 32 885 251" fill="none">\n  <title>DeepSeek \xB7 \u8212\u5C55\u7B7E\u540D</title>\n  <metadata>Font name: Hershey Script 1-stroke\n\nOriginally prepared in 2011 and converted to SVG fonts\nin 2019 by Windell H. Oskay, www.evilmadscientist.com\n\nContents adapted from emergent.unpythonic.net/software/hershey\n by way of "Hershey Fonts in SVG" by Marty McGuire\n http://www.thingiverse.com/thing:6168\n\n-------------------------------------------------------------------\nThe Hershey Fonts are a set of vector fonts with a liberal license.\n\nUSE RESTRICTION:\n    This distribution of the Hershey Fonts may be used by anyone for\n    any purpose, commercial or otherwise, providing that:\n        1. The following acknowledgements must be distributed with\n            the font data:\n            - The Hershey Fonts were originally created by Dr.\n                A. V. Hershey while working at the U. S.\n                National Bureau of Standards.\n            - The format of the Font data in this distribution\n                was originally created by\n                    James Hurt\n                    Cognition, Inc.\n                    900 Technology Park Drive\n                    Billerica, MA 01821\n                    (mit-eddie!ci-dandelion!hurt)\n        2. The font data in this distribution may be converted into\n            any other format *EXCEPT* the format distributed by\n            the U.S. NTIS where each point is described\n            in eight bytes as "xxx yyy:", where xxx and yyy are\n            the coordinate values as ASCII numbers.</metadata>\n  <defs>\n    <linearGradient id="ink" gradientUnits="userSpaceOnUse" x1="100" y1="180" x2="930" y2="130">\n      <stop stop-color="#4D6BFE"/>\n      <stop offset=".58" stop-color="#8197FF"/>\n      <stop offset="1" stop-color="#DCE4FF"/>\n    </linearGradient>\n  </defs>\n  <g stroke="url(#ink)" stroke-width="4.3" stroke-linecap="round" stroke-linejoin="round">\n    <path id="signature-main" d="M 84 153\n         C 103 117 152 82 194 78\n         C 234 73 258 91 252 119\n         C 245 160 205 192 157 199\n         C 133 203 107 196 110 183\n         C 113 172 133 172 149 179\n         C 166 187 176 202 196 201\n         C 217 200 234 190 253 176\n             C 256 174 258 174 259.59 173.3\n             C 261.52 172.49 268.27 170.06 271.18 168.45\n             C 274.1 166.83 275.14 166.02 277.07 163.6\n             C 279 161.17 281.83 157.13 282.78 153.89\n             C 283.73 150.66 283.73 146.63 282.78 144.19\n             C 281.83 141.75 279 140.09 277.07 139.26\n             C 275.14 138.44 274.1 138.44 271.18 139.26\n             C 268.27 140.09 262.49 141.75 259.59 144.19\n             C 256.69 146.63 254.76 149.85 253.8 153.89\n             C 252.83 157.94 252.83 164.4 253.8 168.45\n             C 254.76 172.49 256.69 175.72 259.59 178.15\n             C 262.49 180.57 267.32 182.19 271.18 183\n             C 275.05 183.81 278.91 183.81 282.78 183\n             C 286.64 182.19 292.44 178.96 294.37 178.15\n             C 303 177 304 174 307.59 174.05\n             C 309.52 173.22 316.27 170.73 319.18 169.07\n             C 322.1 167.41 323.14 166.58 325.07 164.09\n             C 327 161.6 329.83 157.46 330.78 154.14\n             C 331.73 150.82 331.73 146.69 330.78 144.18\n             C 329.83 141.68 327 139.97 325.07 139.13\n             C 323.14 138.29 322.1 138.29 319.18 139.13\n             C 316.27 139.97 310.49 141.68 307.59 144.18\n             C 304.69 146.69 302.76 149.99 301.8 154.14\n             C 300.83 158.29 300.83 164.92 301.8 169.07\n             C 302.76 173.22 304.69 176.53 307.59 179.02\n             C 310.49 181.51 315.32 183.17 319.18 184\n             C 323.05 184.83 326.91 184.83 330.78 184\n             C 334.64 183.17 340.44 179.85 342.37 179.02\n             C 357 171 369 153 377 140\n         C 386 125 389 137 383 151\n         C 366 194 362 216 347 240\n         C 342 248 337 245 341 233\n         C 350 208 370 163 393 148\n         C 411 136 424 144 417 160\n         C 410 175 394 185 381 185\n         C 372 185 374 179 382 178\n         C 395 177 408 185 421 183\n         C 447 179 470 151 490 122\n         C 515 87 533 70 555 73\n         C 571 75 561 89 550 94\n         C 529 102 495 96 488 110\n         C 480 128 508 134 524 147\n         C 550 169 522 196 492 202\n         C 473 207 451 205 447 193\n         C 444 181 462 176 477 180\n         C 501 187 529 193 552 178\n             C 555 177 559 174 561.59 174.05\n             C 563.52 173.22 570.27 170.73 573.18 169.07\n             C 576.1 167.41 577.14 166.58 579.07 164.09\n             C 581 161.6 583.83 157.46 584.78 154.14\n             C 585.73 150.82 585.73 146.69 584.78 144.18\n             C 583.83 141.68 581 139.97 579.07 139.13\n             C 577.14 138.29 576.1 138.29 573.18 139.13\n             C 570.27 139.97 564.49 141.68 561.59 144.18\n             C 558.69 146.69 556.76 149.99 555.8 154.14\n             C 554.83 158.29 554.83 164.92 555.8 169.07\n             C 556.76 173.22 558.69 176.53 561.59 179.02\n             C 564.49 181.51 569.32 183.17 573.18 184\n             C 577.05 184.83 580.91 184.83 584.78 184\n             C 588.64 183.17 594.44 179.85 596.37 179.02\n             C 605 178 606 174 609.59 174.05\n             C 611.52 173.22 618.27 170.73 621.18 169.07\n             C 624.1 167.41 625.14 166.58 627.07 164.09\n             C 629 161.6 631.83 157.46 632.78 154.14\n             C 633.73 150.82 633.73 146.69 632.78 144.18\n             C 631.83 141.68 629 139.97 627.07 139.13\n             C 625.14 138.29 624.1 138.29 621.18 139.13\n             C 618.27 139.97 612.49 141.68 609.59 144.18\n             C 606.69 146.69 604.76 149.99 603.8 154.14\n             C 602.83 158.29 602.83 164.92 603.8 169.07\n             C 604.76 173.22 606.69 176.53 609.59 179.02\n             C 612.49 181.51 617.32 183.17 621.18 184\n             C 625.05 184.83 628.91 184.83 632.78 184\n             C 636.64 183.17 642.44 179.85 644.37 179.02\n             C 659 171 677 141 689 120\n         C 701 99 710 74 703 72\n         C 693 69 683 88 675 108\n         C 664 137 664 163 653 186\n         C 667 163 683 149 699 143\n         C 711 139 718 147 710 156\n         C 703 164 692 166 681 164\n         C 689 169 690 179 697 186\n         C 711 203 743 207 777 204\n         C 822 202 871 189 910 162"/>\n    <path id="signature-finish" d="M 199 79 C 182 102 177 127 166 154 C 156 177 142 197 127 198"/>\n  </g>\n</svg>\r\n';

  // assets/whale.svg
  var whale_default = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="63.119629" height="46.403320" viewBox="0 0 63.1196 46.4033" fill="none">\n	<path id="path" d="M62.4575 3.89441C61.7888 3.56726 61.501 4.1908 61.1101 4.50769C60.9763 4.60999 60.863 4.7428 60.75 4.86548C59.7727 5.9082 58.6311 6.59302 57.1394 6.51123C54.9587 6.38855 53.0969 7.07349 51.4512 8.73975C51.1013 6.68506 49.939 5.45837 48.1699 4.67126C47.2441 4.26233 46.3081 3.85352 45.6599 2.96411C45.2073 2.33032 45.084 1.625 44.8577 0.929932C44.7136 0.510864 44.5696 0.081543 44.0862 0.0098877C43.5615 -0.0718994 43.3557 0.367676 43.1501 0.735718C42.3271 2.2384 42.0083 3.89441 42.0391 5.5708C42.1111 9.34277 43.7056 12.3481 46.8738 14.4846C47.2336 14.73 47.3264 14.9753 47.2131 15.333C46.9971 16.0691 46.74 16.7847 46.5137 17.5206C46.3696 17.9908 46.1538 18.093 45.6497 17.8887C43.9114 17.1628 42.4094 16.0895 41.0825 14.7913C38.8298 12.6139 36.7932 10.2117 34.2524 8.33081C33.6558 7.89124 33.0593 7.48242 32.4421 7.09399C29.8499 4.57922 32.7815 2.5144 33.4604 2.26904C34.1702 2.01343 33.7073 1.1344 31.4133 1.14465C29.1196 1.15479 27.0212 1.92151 24.3467 2.94373C23.9558 3.09705 23.5444 3.20947 23.1226 3.30151C20.6951 2.84143 18.1748 2.73926 15.5415 3.03577C10.5835 3.58777 6.62329 5.92859 3.7124 9.92554C0.215088 14.73 -0.60791 20.1886 0.400146 25.8824C1.45972 31.8828 4.5249 36.8508 9.23608 40.7354C14.1221 44.7629 19.7488 46.7357 26.1675 46.3575C30.0659 46.1327 34.4067 45.6113 39.303 41.4713C40.5374 42.0847 41.8335 42.33 43.9834 42.514C45.6394 42.6674 47.2336 42.4323 48.468 42.1766C50.4019 41.7678 50.2683 39.9789 49.5688 39.6517C43.9009 37.0144 45.1455 38.0878 44.0142 37.2189C46.8943 33.8148 51.2351 30.278 52.9324 18.8188C53.0662 17.9091 52.9529 17.3367 52.9324 16.6006C52.9221 16.1509 53.0249 15.9771 53.5393 15.9259C54.9587 15.7625 56.3372 15.3739 57.6023 14.6788C61.2747 12.6753 62.7559 9.38367 63.1055 5.43799C63.157 4.83484 63.0952 4.2113 62.4575 3.89441ZM30.4568 39.4065C24.9639 35.0927 22.2998 33.6718 21.199 33.7332C20.1704 33.7944 20.3557 34.97 20.5818 35.7367C20.8186 36.493 21.1272 37.0144 21.5591 37.6788C21.8574 38.1184 22.0632 38.7727 21.2607 39.2633C19.4915 40.3571 16.416 38.8953 16.272 38.8237C12.6924 36.718 9.69897 33.9375 7.59033 30.1349C5.55347 26.4753 4.37061 22.5499 4.17529 18.3589C4.12378 17.3468 4.42212 16.989 5.43018 16.8051C6.75708 16.5597 8.12524 16.5087 9.45215 16.7029C15.0581 17.5206 19.8311 20.025 23.8323 23.9913C26.116 26.2504 27.844 28.9491 29.6235 31.5864C31.5164 34.3873 33.553 37.0553 36.145 39.2429C37.0605 40.0095 37.791 40.5922 38.4905 41.0215C36.3816 41.2567 32.8638 41.3077 30.4568 39.4065ZM33.0901 22.4886C33.0901 22.0388 33.4502 21.681 33.9026 21.681C34.0056 21.681 34.0981 21.7015 34.1804 21.7322C34.2935 21.7731 34.3965 21.8344 34.4788 21.9264C34.6228 22.0695 34.7051 22.2739 34.7051 22.4886C34.7051 22.9384 34.345 23.2961 33.8923 23.2961C33.4397 23.2961 33.0901 22.9384 33.0901 22.4886ZM41.2676 26.6798C40.7432 26.8944 40.2185 27.0784 39.7144 27.0989C38.9326 27.1398 38.0789 26.8229 37.616 26.4344C36.896 25.8313 36.3816 25.494 36.1658 24.441C36.073 23.9913 36.1245 23.2961 36.2068 22.8975C36.3921 22.0388 36.1863 21.4868 35.5793 20.986C35.0857 20.577 34.4583 20.4646 33.769 20.4646C33.5117 20.4646 33.2751 20.3522 33.1003 20.2601C32.8123 20.1171 32.5757 19.7593 32.802 19.3197C32.874 19.1766 33.2239 18.8291 33.3062 18.7677C34.2422 18.2362 35.3223 18.4099 36.3201 18.8086C37.2458 19.1869 37.9453 19.882 38.9534 20.8633C39.9819 22.0491 40.167 22.3762 40.7534 23.2655C41.2163 23.9607 41.6379 24.6761 41.926 25.494C42.1008 26.0051 41.8745 26.4242 41.2676 26.6798Z" fill-rule="nonzero" fill="#4D6BFE"/>\n</svg>';

  // src/decision.js
  function decide(mode, state, today) {
    const resolved = mode === "daily" || mode === "off" ? mode : "every";
    const skip = { play: false, recordDate: false };
    if (resolved === "off" || state.playedThisSession) return skip;
    if (resolved === "daily" && state.lastPlayedDate === today) return skip;
    return { play: true, recordDate: resolved === "daily" };
  }

  // src/boot.js
  var SESSION_KEY = "dsh-signature-startup-animation.played";
  var DATE_KEY = "dsh-signature-startup-animation.lastPlayedDate";
  var WORKSPACE_WAIT_MS = 2400;
  var WATCHDOG_MS = 12e3;
  function read(storage, key) {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }
  function write(storage, key, value) {
    try {
      storage.setItem(key, value);
    } catch {
    }
  }
  function localDate(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${String(date.getFullYear()).padStart(4, "0")}-${month}-${day}`;
  }
  function waitForWorkspace(root, signal) {
    const window = root.ownerDocument.defaultView;
    return new Promise((resolve) => {
      let frame;
      const finish = () => {
        observer.disconnect();
        window.clearTimeout(timer);
        window.cancelAnimationFrame(frame);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const check = () => {
        if (!root.querySelector(":scope > :not([data-dsh-boot])")) return;
        observer.disconnect();
        frame = window.requestAnimationFrame(() => {
          frame = window.requestAnimationFrame(finish);
        });
      };
      const observer = new window.MutationObserver(check);
      const timer = window.setTimeout(finish, WORKSPACE_WAIT_MS);
      signal.addEventListener("abort", finish, { once: true });
      observer.observe(root, { childList: true });
      check();
    });
  }
  function start() {
    const mode = globalThis.__DSH_SPLASH_MODE__;
    delete globalThis.__DSH_SPLASH_MODE__;
    const decision = decide(mode, {
      playedThisSession: read(sessionStorage, SESSION_KEY) === "1",
      lastPlayedDate: read(localStorage, DATE_KEY)
    }, localDate(/* @__PURE__ */ new Date()));
    if (!decision.play) return;
    write(sessionStorage, SESSION_KEY, "1");
    const lifetime = new AbortController();
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    Object.assign(host.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647"
    });
    (document.body ?? document.documentElement).append(host);
    let cleaned = false;
    let watchdog;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(watchdog);
      host.remove();
    };
    watchdog = setTimeout(() => {
      cleanup();
      lifetime.abort();
    }, WATCHDOG_MS);
    try {
      const workspace = document.getElementById("root");
      playSplash(host, {
        assets: { defaults: config_default, signature: signature_default, whale: whale_default },
        signal: lifetime.signal,
        waitForStart: workspace ? (signal) => waitForWorkspace(workspace, signal) : void 0,
        onStart() {
          if (decision.recordDate) write(localStorage, DATE_KEY, localDate(/* @__PURE__ */ new Date()));
        }
      }).then(cleanup, (error) => {
        console.warn("Startup animation skipped", error);
        cleanup();
      });
    } catch (error) {
      console.warn("Startup animation skipped", error);
      cleanup();
    }
  }
  try {
    start();
  } catch (error) {
    console.warn("Startup animation skipped", error);
  }
})();
