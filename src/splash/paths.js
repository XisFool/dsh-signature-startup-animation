import { clamp, mix, smooth } from './timeline.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function readArtwork(window, xml, selector) {
  const root = new window.DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
  const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const paths = [...root.querySelectorAll(selector)].map(path => path.getAttribute('d'));
  if (root.namespaceURI !== SVG_NS || viewBox.length !== 4 || !viewBox.every(Number.isFinite)
    || viewBox[2] <= 0 || viewBox[3] <= 0 || !paths.length || paths.some(path => !path)) {
    throw new Error('Invalid splash artwork');
  }
  return { viewBox, paths };
}

export function locate(artwork, size, widthRatio) {
  const [left, top, width, height] = artwork.viewBox;
  const scale = size.width * widthRatio / width;
  const bounds = {
    x: (size.width - width * scale) / 2,
    y: (size.height - height * scale) / 2,
    width: width * scale,
    height: height * scale,
  };
  return {
    bounds,
    scale,
    x: bounds.x - left * scale,
    y: bounds.y - top * scale,
  };
}

const distance = (from, to) => Math.hypot(to.x - from.x, to.y - from.y);

function flattenStroke(d, location) {
  // Both assets use absolute cubic paths. Flatten each segment once instead
  // of asking Chromium to recompute the geometry for each sampled point.
  const tokens = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const vertices = [];
  let index = 0;
  let command;
  const readPoint = () => {
    const x = Number(tokens[index++]);
    const y = Number(tokens[index++]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Invalid splash stroke coordinate');
    return { x: location.x + x * location.scale, y: location.y + y * location.scale };
  };
  while (index < tokens.length) {
    if (/^[a-z]$/i.test(tokens[index])) command = tokens[index++];
    if (command === 'M' && vertices.length === 0) {
      vertices.push(readPoint());
      command = 'L';
    } else if (command === 'L') {
      vertices.push(readPoint());
    } else if (command === 'C' && vertices.length > 0) {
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
        vertices.push({ x: a * from.x + b * first.x + c * second.x + e * to.x,
          y: a * from.y + b * first.y + c * second.y + e * to.y });
      }
    } else if (command === 'Z' && vertices.length > 0) {
      vertices.push(vertices[0]);
      command = undefined;
    } else {
      throw new Error('Unsupported splash stroke command');
    }
  }
  return vertices;
}

export function sampleStroke(d, location) {
  const vertices = flattenStroke(d, location);
  const lengths = new Float64Array(vertices.length);
  for (let index = 1; index < vertices.length; index += 1) {
    lengths[index] = lengths[index - 1] + distance(vertices[index - 1], vertices[index]);
  }
  const size = lengths.at(-1);
  if (!Number.isFinite(size) || size <= 0) throw new Error('Empty splash stroke');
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

  // Weight points around bends so the tip slows into a loop and accelerates on its way out.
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
  let start = 0;
  let end = weights.length - 1;
  while (end - start > 1) {
    const middle = (start + end) >> 1;
    if (weights[middle] <= target) start = middle;
    else end = middle;
  }
  return start + clamp((target - weights[start]) / (weights[end] - weights[start]));
}

export function strokePath(stroke, from = 0, to = stroke.points.length - 1, path = new Path2D()) {
  const start = pointAt(stroke, from);
  path.moveTo(start.x, start.y);
  for (let index = Math.floor(from) + 1; index < to; index += 1) {
    const point = stroke.points[index];
    path.lineTo(point.x, point.y);
  }
  const end = pointAt(stroke, to);
  path.lineTo(end.x, end.y);
  return path;
}

export function createInk(strokes, liftRatio) {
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
    },
  };
}

export function distribute(strokes, count) {
  const length = strokes.reduce((sum, stroke) => sum + stroke.size, 0);
  let offset = 0;
  let strokeIndex = 0;
  return Array.from({ length: count }, (_, index) => {
    const distance = length * (index + 0.5) / count;
    while (offset + strokes[strokeIndex].size < distance) {
      offset += strokes[strokeIndex].size;
      strokeIndex += 1;
    }
    const stroke = strokes[strokeIndex];
    return pointAt(stroke, (stroke.points.length - 1) * (distance - offset) / stroke.size);
  });
}
