import type { FileId } from "../../webshop.ts";

export const first: FileId = "server";

export const VIEW = { height: 480, width: 1000 };

const ZOOM = 2.1;
const RADIUS = 130;

export const spots: Record<FileId, { x: number; y: number }> = {
  cart: { x: 724, y: 238 },
  legacy: { x: 384, y: 182 },
  logo: { x: 281, y: 312 },
  server: { x: 527, y: 112 },
  test: { x: 829, y: 296 },
};

export const lensAt = ({ x, y }: { x: number; y: number }) => ({
  inside: `translate(${RADIUS - ZOOM * x}px,${RADIUS - ZOOM * y}px) scale(${ZOOM})`,
  lens: `translate(${x - RADIUS}px,${y - RADIUS}px)`,
});
