import type { Point } from "./spring.ts";
import { ZERO } from "./spring.ts";

interface Drag {
  cancel: () => void;
  end: (speed: Point) => void;
  move: (by: Point) => void;
  start: () => boolean;
  tap: () => void;
}

interface Sample extends Point {
  time: number;
}

const MEMORY = 80;
const STILL = 50;
const TAP = 4;
const FLIGHT = 0.2;

export const flung = ({ x, y }: Point) => ({ x: x * FLIGHT, y: y * FLIGHT });

export const resisted = (
  value: number,
  [low, high]: [number, number],
  give: number
) => {
  const inside = Math.min(high, Math.max(low, value));

  return inside + (value - inside) * give;
};

const sampleOf = (event: PointerEvent) =>
  ({
    time: event.timeStamp,
    x: event.clientX,
    y: event.clientY,
  }) satisfies Sample;

const speedOf = (samples: Sample[]) => {
  const [first] = samples;
  const last = samples.at(-1);
  const time = first && last ? (last.time - first.time) / 1000 : 0;

  return first && last && time > 0
    ? { x: (last.x - first.x) / time, y: (last.y - first.y) / time }
    : ZERO;
};

export const drag = (element: Element, on: Drag) => {
  let origin: Point | null = null;
  let pointer = -1;
  let samples: Sample[] = [];
  let moved = 0;

  const listen = (name: string, hear: (event: PointerEvent) => void) => {
    element.addEventListener(name, (event) => {
      if (event instanceof PointerEvent) {
        hear(event);
      }
    });
  };

  const remember = (event: PointerEvent) => {
    const isOld = ({ time }: Sample) => event.timeStamp - time > MEMORY;
    const start = Math.max(0, samples.findLastIndex(isOld));
    samples = [...samples.slice(start), sampleOf(event)];
  };

  const movedOrRested = (event: PointerEvent) => {
    const last = samples.at(-1);

    return (
      last?.x !== event.clientX ||
      last.y !== event.clientY ||
      event.timeStamp - last.time > STILL
    );
  };

  const follow = () => {
    const hand = samples.at(-1);

    if (origin && hand) {
      const by = {
        x: hand.x + window.scrollX - origin.x,
        y: hand.y + window.scrollY - origin.y,
      };

      moved = Math.max(moved, Math.hypot(by.x, by.y));
      on.move(by);
    }
  };

  const stop = () => {
    origin = null;
    element.classList.remove("held");
  };

  const cancel = () => {
    if (origin) {
      stop();
      on.cancel();
    }
  };

  listen("pointerdown", (event) => {
    if (event.button !== 0 || origin || !on.start()) {
      return;
    }

    element.setPointerCapture(event.pointerId);
    element.classList.add("held");
    pointer = event.pointerId;
    origin = { x: event.pageX, y: event.pageY };
    samples = [];
    moved = 0;
    remember(event);
  });

  listen("pointermove", (event) => {
    if (event.pointerId === pointer) {
      remember(event);
      follow();
    }
  });

  listen("pointerup", (event) => {
    if (origin && event.pointerId === pointer) {
      if (movedOrRested(event)) {
        remember(event);
      }

      stop();

      if (moved < TAP) {
        on.tap();
      } else {
        on.end(speedOf(samples));
      }
    }
  });

  const lose = (event: PointerEvent) => {
    if (event.pointerId === pointer) {
      cancel();
    }
  };

  listen("pointercancel", lose);
  listen("lostpointercapture", lose);

  element.addEventListener(
    "touchstart",
    (event) => {
      if (origin) {
        event.preventDefault();
      }
    },
    { passive: false }
  );

  window.addEventListener("scroll", follow, { passive: true });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      cancel();
    }
  });
};
