import { calm } from "./calm.ts";

export interface Point {
  x: number;
  y: number;
}

export const ZERO: Point = { x: 0, y: 0 };

type Draw = (point: Point) => void;

interface Flight {
  damping?: number;
  draw?: Draw;
  flick?: Point;
  rest?: number;
  stiffness?: number;
}

const STEP = 0.004;
const LONGEST_FRAME = 0.05;

export const movable = (draw: Draw, start = ZERO) => {
  let at = start;
  let pace = ZERO;
  let frame = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    pace = ZERO;
  };

  const place = (point: Point) => {
    at = point;
    draw(point);
  };

  const send = (to: Point, flight: Flight = {}) => {
    const { damping = 26, rest = 0.05, stiffness = 220 } = flight;
    const show = flight.draw ?? draw;
    const speed = flight.flick ?? pace;
    stop();
    pace = speed;
    let before = performance.now();

    const pull = (axis: "x" | "y") =>
      (to[axis] - at[axis]) * stiffness - pace[axis] * damping;

    const advance = (time: number) => {
      pace = { x: pace.x + pull("x") * time, y: pace.y + pull("y") * time };
      at = { x: at.x + pace.x * time, y: at.y + pace.y * time };
    };

    const finish = () => {
      pace = ZERO;
      at = to;
      show(at);
    };

    const tick = (now: number) => {
      let left = Math.min(LONGEST_FRAME, (now - before) / 1000);
      before = now;

      while (left > 0) {
        advance(Math.min(left, STEP));
        left -= STEP;
      }

      const away = Math.hypot(to.x - at.x, to.y - at.y);

      if (away + Math.hypot(pace.x, pace.y) / 60 < rest) {
        finish();
      } else {
        show(at);
        frame = requestAnimationFrame(tick);
      }
    };

    if (calm()) {
      finish();
    } else {
      frame = requestAnimationFrame(tick);
    }
  };

  return { place, send, stop, at: () => at };
};
