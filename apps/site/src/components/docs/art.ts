import lens from "../../assets/art/lens.svg";
import { drawn } from "../../city.ts";

interface Art {
  image: { height: number; src: string; srcset?: string; width: number };
  wide?: boolean;
}

export const art = new Map<string, Art>([
  ["docs/install", { image: await drawn("shore", 1600), wide: true }],
  ["docs/limits", { image: await drawn("wall", 1600), wide: true }],
  ["docs/logs", { image: lens }],
  ["docs/network", { image: await drawn("gate", 480) }],
  ["docs/review", { image: await drawn("roof", 420) }],
]);
