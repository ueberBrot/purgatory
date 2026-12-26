import type { Point } from "./spring.ts";

export const inUnits = (
  { x, y }: Point,
  { ownerSVGElement: drawing }: SVGElement
) => {
  const units = drawing
    ? drawing.viewBox.baseVal.width / drawing.getBoundingClientRect().width
    : 1;

  return { x: x * units, y: y * units };
};
