export const clamp = value => Math.min(1, Math.max(0, value));
export const mix = (from, to, amount) => from + (to - from) * amount;
export const smooth = value => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

export function createTimeline(durations) {
  let end = 0;
  const stages = ['signature', 'hold', 'transition', 'whaleOutline', 'whaleFill', 'whalePulse', 'fade']
    .map(name => {
      const start = end;
      const duration = durations[name];
      end += duration;
      return { name, start, duration, end };
    });
  return {
    duration: end,
    at(elapsed) {
      const stage = stages.find(item => elapsed < item.end);
      return stage && { name: stage.name, progress: clamp((elapsed - stage.start) / stage.duration) };
    },
  };
}

export function createQuality(particles) {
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
    },
  };
}
