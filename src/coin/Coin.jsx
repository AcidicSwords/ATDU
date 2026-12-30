import { useLayoutEffect, useRef } from "react";
import { BRAKE_AT, rotationAt } from "./mechanics.js";
import obverse from "./obverse.webp";
import reverse from "./reverse.webp";

const dies = [obverse, reverse].map((src) => {
  const image = new Image();
  image.src = src;
  return image;
});

const PI = Math.PI;
const tilt = 0.29;

// Orthographic projection of a cylinder rotating about a diameter. The rim
// is widest exactly when the face passes through zero projected area.
function draw(ctx, angle, roll = 0) {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const face = dies[Number(cos < 0)];
  const depth = Math.abs(sin) * 0.17;
  const radius = Math.abs(cos);
  const center = -Math.sign(sin * cos) * depth / 2;
  const { width } = ctx.canvas;
  const size = width * 0.488;
  ctx.setTransform(size, 0, 0, size, width / 2, width / 2);
  ctx.clearRect(-1.1, -1.1, 2.2, 2.2);
  ctx.rotate(roll);

  if (depth > 0.001) {
    // The visible half of the reeded edge, with foreshortened spacing.
    ctx.save();
    if (center > 0) ctx.scale(1, -1);
    ctx.beginPath();
    ctx.ellipse(0, depth / 2, 1, radius, 0, 0, PI);
    ctx.ellipse(0, -depth / 2, 1, radius, 0, PI, 2 * PI);
    ctx.closePath();
    ctx.clip();
    const band = ctx.createLinearGradient(-1, 0, 1, 0);
    ["#393b3e", "#cccac5", "#494b4e", "#fffdf5", "#585b5e", "#2a2c2f", "#b4b7bc", "#484b4f"]
      .forEach((color, i) => band.addColorStop(i / 7, color));
    ctx.fillStyle = band;
    ctx.fillRect(-1, -1.05, 2, 2.1);
    ctx.fillStyle = "#0a0c0e9c";
    for (let i = 0; i < 62; i++) {
      const a = i * PI / 62;
      const x = Math.cos(a);
      ctx.fillRect(x, -1.05, Math.cos(a + 0.022) - x, 2.1);
    }
    ctx.restore();
  }

  if (radius < 0.002) return;
  ctx.translate(0, center);
  ctx.scale(1, radius);
  if (face.complete && face.naturalWidth) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(face, -1, -1, 2, 2);
  } else {
    // Keep the grip visible while either engraving is still in transit.
    ctx.beginPath();
    ctx.arc(0, 0, .97, 0, 2 * PI);
    ctx.fillStyle = "#424448";
    ctx.fill();
    ctx.strokeStyle = "#cfcecb";
    ctx.lineWidth = .05;
    ctx.stroke();
  }
  // A fixed light crosses the relief as the normal turns.
  const flash = Math.sin(angle * 2);
  ctx.beginPath();
  ctx.arc(0, 0, 0.995, 0, 2 * PI);
  ctx.clip();
  const light = ctx.createLinearGradient(-0.4, -1, 0.4, 1);
  light.addColorStop(0, "#14161a44");
  light.addColorStop(0.5 + 0.4 * flash, "#fffdf480");
  light.addColorStop(1, "#14161a77");
  ctx.globalAlpha = Math.min(1, Math.abs(flash - Math.sin(2 * tilt))) * 0.58;
  ctx.fillStyle = light;
  ctx.fillRect(-1, -1, 2, 2);
}

// One flight per saved toss. Manual advance seeks to the same braking point
// as the timer. Rendering never supplies randomness or writes to the Ledger.
export function PhysicalCoin({ lift = 0, from = 0, to = 0, motion = "still", duration = 0 }) {
  const ref = useRef(null);
  const grip = useRef(lift);
  const redraw = useRef(null);

  // Size and load once per canvas. A moving finger needs only a new pose.
  useLayoutEffect(() => {
    const canvas = ref.current;
    const refresh = () => redraw.current?.();
    function fit() {
      const pixels = Math.min(512, Math.round(canvas.clientWidth * window.devicePixelRatio));
      if (pixels <= 0 || canvas.width === pixels) return;
      canvas.width = canvas.height = pixels;
      refresh();
    }
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(canvas);
    for (const image of dies) image.addEventListener("load", refresh);
    return () => {
      resize.disconnect();
      for (const image of dies) image.removeEventListener("load", refresh);
    };
  }, []);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const seat = canvas.parentElement;
    // A tap or key lifts the grip with a CSS transition. Read its easing
    // directly so the face and shadow follow it, including on reversal.
    // During a drag or reduced motion there is no transition to follow.
    const previous = grip.current;
    const travel = motion === "still" && previous !== lift && seat.parentElement.getAnimations?.()
      .find((animation) => animation.transitionProperty === "transform");
    const elapsed = duration * (motion === "spin" ? BRAKE_AT : motion === "brake" ? 1 - BRAKE_AT : 1);
    const start = performance.now();
    let frame;

    function paint(now) {
      const t = elapsed ? Math.min(1, Math.max(0, (now - start) / elapsed)) : 1;
      const progress = travel ? travel.effect.getComputedTiming().progress ?? 1 : 1;
      grip.current = motion === "cast" ? lift * (1 - t) : previous + (lift - previous) * progress;
      let pitch = tilt + to * PI - grip.current * 0.78;
      let roll = -grip.current * 0.09;
      let rise = 0;
      if (motion === "cast") {
        // Tip the Coin out of the grip. Full revolutions and an impact only
        // belong to a live toss, never to Record, Day or Load.
        pitch -= 1.03 * Math.sin(PI * t);
      } else if (motion === "spin" || motion === "brake") {
        const u = motion === "spin" ? t * BRAKE_AT : BRAKE_AT + t * (1 - BRAKE_AT);
        rise = 4 * u * (1 - u);
        pitch = tilt + PI * rotationAt(u, duration, from, to);
        roll = 0.19 * Math.sin(u * PI * 1.4) * rise;
      } else if (motion === "land") {
        // Contact, a short rebound and a much smaller second one.
        const bounce = (2 * t) % 1;
        rise = (t < .5 ? .11 : .022) * 4 * bounce * (1 - bounce);
        pitch += 0.52 * Math.sin(t * 3 * PI) * (1 - t) ** 2;
        roll += 0.09 * Math.sin(t * 2 * PI) * (1 - t);
      }
      ctx.save();
      draw(ctx, pitch, roll);
      ctx.restore();
      seat.style.setProperty("--lift", String(grip.current));
      seat.style.setProperty("--rise", String(rise));
      seat.style.setProperty("--face", String(Math.abs(Math.cos(pitch))));
      if (t < 1 || travel?.playState === "running") frame = requestAnimationFrame(paint);
    }

    redraw.current = () => {
      cancelAnimationFrame(frame);
      paint(performance.now());
    };
    redraw.current();
    return () => {
      redraw.current = null;
      cancelAnimationFrame(frame);
    };
  }, [duration, from, lift, motion, to]);

  return (
    <span className="physical-coin" data-motion={motion} aria-hidden="true">
      <canvas ref={ref} width="384" height="384" />
    </span>
  );
}
