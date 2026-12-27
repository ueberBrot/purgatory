import { calm } from "../../scripts/calm.ts";
import type { Point } from "../../scripts/spring.ts";

interface Piece {
  away: number;
  corners: Point[];
  middle: Point;
  shine: number;
  spin: number;
}

const WIDTH = 1000;
const HEIGHT = 440;
const BLOW: Point = { x: 512, y: 104 };
const FLAT = 0.82;
const RAYS = 13;
const RINGS = [0, 58, 128, 222, 350, 700];
const SHARPEST = 2;
const HEAL_TIME = 200;
const FALL_TIME = 620;
const WAVE_TIME = 150;
const INK = "239 233 219";
const GLEAM = [120, 390] as const;
const EDGE = { from: 0.7, height: 2, middle: 0.51, width: 1.1 };

const chanceFrom = (seed: number) => {
  let state = seed;

  return () => {
    state = (state * 48_271) % 2_147_483_647;

    return state / 2_147_483_647;
  };
};

const netOf = (chance: () => number) =>
  Array.from({ length: RAYS }, (_ray, ray) => {
    let angle = ((ray + 0.3 + chance() * 0.55) / RAYS) * Math.PI * 2;

    return RINGS.map((ring, at) => {
      angle += (chance() - 0.5) * 0.16;
      const reach = at === RINGS.length - 1 ? 1 : 0.78 + chance() * 0.44;

      return {
        x: BLOW.x + Math.cos(angle) * ring * reach,
        y: BLOW.y + Math.sin(angle) * ring * reach * FLAT,
      };
    });
  });

const piecesOf = (net: Point[][], chance: () => number) =>
  net.flatMap((ray, at) => {
    const next = net[(at + 1) % net.length] ?? ray;

    return ray.slice(1).map((outer, ring) => {
      const corners = [ray[ring], outer, next[ring + 1], next[ring]].filter(
        (corner) => corner !== undefined
      );

      const middle = {
        x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
        y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
      };

      return {
        corners,
        middle,
        away: Math.hypot(middle.x - BLOW.x, middle.y - BLOW.y),
        shine: chance(),
        spin: (chance() - 0.5) * 0.9,
      } satisfies Piece;
    });
  });

const outline = (
  pen: CanvasRenderingContext2D,
  points: Point[],
  isClosed: boolean
) => {
  pen.beginPath();

  for (const [at, { x, y }] of points.entries()) {
    if (at === 0) {
      pen.moveTo(x, y);
    } else {
      pen.lineTo(x, y);
    }
  }

  if (isClosed) {
    pen.closePath();
  }
};

const gleamOf = (pen: CanvasRenderingContext2D) => {
  const [near, far] = GLEAM;
  const { x, y } = BLOW;
  const gleam = pen.createRadialGradient(x, y, near, x, y, far);
  gleam.addColorStop(0, `rgb(${INK})`);
  gleam.addColorStop(1, `rgb(${INK} / 0)`);

  return gleam;
};

const between = (from: Point, to: Point, share: number) => ({
  x: from.x + (to.x - from.x) * share,
  y: from.y + (to.y - from.y) * share,
});

const easeOut = (share: number) => 1 - (1 - share) ** 3;

const shownOf = (image: HTMLImageElement) => {
  const clipped = getComputedStyle(image).clipPath.split(" ").at(2) ?? "0%)";

  return image.complete ? 1 - Number(clipped.replace("%)", "")) / 100 : 0;
};

const softenEdge = (
  pen: CanvasRenderingContext2D,
  reach: number,
  { height, width }: { height: number; width: number }
) => {
  pen.save();
  pen.globalCompositeOperation = "destination-in";
  pen.translate(width * EDGE.middle, 0);
  pen.scale(width * EDGE.width * reach, height * EDGE.height * reach);
  const edge = pen.createRadialGradient(0, 0, EDGE.from, 0, 0, 1);
  edge.addColorStop(0, "#000");
  edge.addColorStop(1, "transparent");
  pen.fillStyle = edge;
  pen.fillRect(-1 / reach, 0, 2 / reach, 1 / reach);
  pen.restore();
};

export const crackable = (city: HTMLElement) => {
  const canvas = city.querySelector("canvas");
  const mirror = city.querySelector(".mirror");
  const pen = canvas?.getContext("2d");
  const chance = chanceFrom(20);
  const gleam = pen ? gleamOf(pen) : "transparent";
  const net = netOf(chance);
  const pieces = piecesOf(net, chance);
  const picture = document.createElement("canvas");

  let frame = 0;
  let depth = 0;

  const show = (now?: "breaks" | "falls") => {
    city.classList.toggle("breaks", now === "breaks");
    city.classList.toggle("falls", now === "falls");
  };

  const prepare = () => {
    if (canvas) {
      const { width } = canvas.getBoundingClientRect();
      const sharp = Math.min(SHARPEST, window.devicePixelRatio);
      canvas.width = Math.round(width * sharp);
      canvas.height = Math.round((canvas.width * HEIGHT) / WIDTH);
    }
  };

  const takePicture = () => {
    const copy = picture.getContext("2d");

    if (!(canvas && copy && mirror)) {
      return;
    }

    const { left, top, width } = canvas.getBoundingClientRect();
    picture.width = canvas.width;
    picture.height = canvas.height;
    copy.scale(canvas.width / width, canvas.width / width);

    for (const image of mirror.querySelectorAll("img")) {
      const box = image.getBoundingClientRect();
      const shown = shownOf(image);

      if (shown > 0) {
        copy.save();
        copy.beginPath();
        copy.rect(
          box.left - left,
          box.top - top,
          box.width,
          box.height * shown
        );
        copy.clip();
        copy.drawImage(
          image,
          box.left - left,
          box.top - top,
          box.width,
          box.height
        );
        copy.restore();
      }
    }

    const reach = Number(getComputedStyle(mirror).getPropertyValue("--reach"));

    if (reach < 1) {
      softenEdge(copy, Math.max(reach, 0.001), {
        height: (width * HEIGHT) / WIDTH,
        width,
      });
    }
  };

  const wipe = () => {
    if (pen && canvas) {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, canvas.width, canvas.height);
      pen.scale(canvas.width / WIDTH, canvas.width / WIDTH);
    }
  };

  const drawPiece = (
    { corners, middle, shine }: Piece,
    at: { alpha: number; glint: number; spin: number; x: number; y: number }
  ) => {
    if (!pen) {
      return;
    }

    pen.save();
    pen.globalAlpha = at.alpha;
    pen.translate(middle.x + at.x, middle.y + at.y);
    pen.rotate(at.spin);
    pen.translate(-middle.x, -middle.y);
    outline(pen, corners, true);
    pen.save();
    pen.clip();
    pen.drawImage(picture, 0, 0, WIDTH, HEIGHT);
    pen.globalAlpha = at.alpha * at.glint * shine * 0.16;
    pen.fillStyle = gleam;
    pen.fill();
    pen.restore();
    pen.globalAlpha = at.alpha * at.glint * (0.16 + shine * 0.5);
    pen.strokeStyle = gleam;
    pen.lineWidth = 0.8;
    pen.stroke();
    pen.restore();
  };

  const drawCracks = (reach: number) => {
    if (!pen) {
      return;
    }

    pen.save();
    pen.strokeStyle = gleam;

    const shares = RINGS.map((ring, at) => {
      const next = RINGS[at + 1] ?? ring;

      return Math.min(1, Math.max(0, (reach - ring) / (next - ring || 1)));
    });

    for (const ray of net) {
      for (const [ring, share] of shares.entries()) {
        const from = ray[ring];
        const to = ray[ring + 1];

        if (from && to && share > 0) {
          outline(pen, [from, between(from, to, share)], false);
          pen.globalAlpha = 0.95 - ring * 0.12;
          pen.lineWidth = 1.7 - ring * 0.26;
          pen.stroke();
        }
      }
    }

    for (const [at, ray] of net.entries()) {
      for (const [ring, share] of shares.entries()) {
        const from = ray[ring];
        const to = net[(at + 1) % net.length]?.[ring];

        if (ring > 0 && from && to && share > 0) {
          const grown = Math.min(1, share * 2.2);
          outline(pen, [from, between(from, to, grown)], false);
          pen.globalAlpha = 0.75 - ring * 0.1;
          pen.lineWidth = 1.2 - ring * 0.16;
          pen.stroke();
        }
      }
    }

    pen.restore();
  };

  const drawHeld = () => {
    const reach = depth ** 1.25 * 640;
    takePicture();
    wipe();
    pen?.drawImage(picture, 0, 0, WIDTH, HEIGHT);

    for (const piece of pieces) {
      const loose = Math.min(1, Math.max(0, (reach - piece.away) / 160));

      if (loose > 0) {
        const push = (loose * 2.6) / Math.max(1, piece.away);
        drawPiece(piece, {
          alpha: 1,
          glint: loose * 0.8,
          spin: piece.spin * loose * 0.012,
          x: (piece.middle.x - BLOW.x) * push,
          y: (piece.middle.y - BLOW.y) * push,
        });
      }
    }

    drawCracks(reach);
  };

  const play = (
    time: number,
    draw: (share: number) => void,
    end?: () => void
  ) => {
    cancelAnimationFrame(frame);
    const from = performance.now();

    const tick = (now: number) => {
      const share = Math.min(1, Math.max(0, (now - from) / time));
      draw(share);

      if (share < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        end?.();
      }
    };

    frame = requestAnimationFrame(tick);
  };

  const mend = () => {
    cancelAnimationFrame(frame);
    depth = 0;
    show();
  };

  return {
    mend,

    press: (time: number) => {
      if (calm() || !pen) {
        return;
      }

      if (depth === 0) {
        prepare();
      }

      const start = depth;
      drawHeld();
      show("breaks");
      play(time, (share) => {
        depth = start + (1 - start) * share;
        drawHeld();
      });
    },

    release: () => {
      const start = depth;

      if (start > 0) {
        play(
          HEAL_TIME,
          (share) => {
            depth = start * (1 - easeOut(share));
            drawHeld();
          },
          mend
        );
      }
    },

    shatter: () => {
      if (depth === 0) {
        return;
      }

      depth = 0;
      show("falls");
      play(
        FALL_TIME + WAVE_TIME,
        (share) => {
          const now = share * (FALL_TIME + WAVE_TIME);
          wipe();

          for (const piece of pieces) {
            const wait = Math.min(1, piece.away / 500) * WAVE_TIME;
            const fallen = Math.min(1, Math.max(0, (now - wait) / FALL_TIME));

            if (fallen < 1) {
              const push = 2.6 / Math.max(1, piece.away);
              drawPiece(piece, {
                alpha: 1 - Math.max(0, (fallen - 0.35) / 0.65) ** 1.4,
                glint: 0.8 + Math.sin(fallen * 6 + piece.shine * 6) * 0.2,
                spin: piece.spin * (0.012 + fallen * 0.9),
                x: (piece.middle.x - BLOW.x) * (push + fallen * 0.09),
                y: (piece.middle.y - BLOW.y) * push + fallen ** 2 * 300,
              });
            }
          }
        },
        mend
      );
    },
  };
};
