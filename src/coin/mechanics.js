export const BRAKE_AT = 0.64;
export const FLIP_MS = 1580;
export const LAND_MS = 300;

// Measure rotation in half turns. Both faces have the same launch and
// ascent. Blend in the final half turn on the way down, without reversing.
export function rotationAt(time, duration, from, to) {
  const turns = Math.max(1, Math.round(duration / 560));
  const descent = Math.max(0, 2 * time - 1);
  const blend = descent * descent * (3 - 2 * descent);
  const spin = time + .2 * time * (1 - time);
  return from + (2 * turns + .5) * spin + (from === to ? -.5 : .5) * blend;
}

// Short, inharmonic impacts. Each material is synthesized once, then replayed
// at contact. No Side, Wager or result enters the audio path.
export function startMechanicalSound(enabled) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!enabled || !Audio) return null;
  let context;
  try {
    context = new Audio();
    context.resume().catch(() => {});
    return engage(context);
  } catch {
    context?.close().catch(() => {});
    return null;
  }
}

function engage(context) {
  function strike(seconds, modes, grit) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / context.sampleRate;
      let value = grit * Math.sin(i * i * 0.73) * Math.exp(-520 * t);
      for (const [frequency, volume, decay] of modes) {
        value += volume * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-decay * t);
      }
      data[i] = value * Math.min(1, t * 3600, (seconds - t) * 200);
    }
    return buffer;
  }
  const pawl = strike(0.055, [[840, 0.3, 176], [2031, 0.19, 96], [3742, 0.09, 142]], 0.52);
  const rim = strike(0.29, [[610, 0.21, 55], [2120, 0.16, 28], [3375, 0.15, 23], [5190, 0.08, 42]], 0.35);
  const seat = strike(0.14, [[103, 0.64, 38], [182, 0.35, 61], [411, 0.3, 103]], 0.26);
  let ticks;

  function play(buffer, level, delay = 0, rate = 1, output = context.destination) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = level;
    source.connect(gain).connect(output);
    source.start(context.currentTime + delay);
  }

  function stopTicks() {
    ticks?.disconnect();
    ticks = null;
  }

  play(pawl, 0.26);
  play(seat, 0.22, 0.025);
  return {
    load() {
      play(pawl, 0.2, 0, 0.8);
      play(pawl, 0.12, 0.052);
    },
    spin(duration, braking) {
      stopTicks();
      ticks = context.createGain();
      ticks.connect(context.destination);
      if (!braking) play(rim, 0.23, 0, 1.18, ticks);
      // Space the ticks further apart as the coin slows.
      const count = 2 * Math.max(1, Math.round(duration / 420));
      for (let i = 1; i < count; i++) {
        const t = 1 - Math.sqrt(1 - i / count);
        if ((t >= BRAKE_AT) !== braking) continue;
        const delay = (t - (braking ? BRAKE_AT : 0)) * duration / 1000;
        play(pawl, 0.115, delay, 0.9 + (i % 2) * 0.08, ticks);
      }
    },
    land(duration) {
      stopTicks();
      play(seat, 0.42);
      play(rim, 0.37);
      // The first rebound returns halfway through the landing.
      play(rim, 0.15, duration / 2000, 0.92);
    },
    print() {
      for (let i = 0; i < 5; i++) play(pawl, 0.12, i * 0.043, 0.69 + (i % 2) * 0.08);
    },
    stopTicks,
    close() {
      stopTicks();
      context.close().catch(() => {});
    },
  };
}
