import { drag, flung, resisted } from "../../scripts/drag.ts";
import { needDrawing } from "../../scripts/find.ts";
import type { Point } from "../../scripts/spring.ts";
import { movable } from "../../scripts/spring.ts";
import { inUnits } from "../../scripts/units.ts";
import type { FileId } from "../../webshop.ts";
import { files } from "../../webshop.ts";
import { first, lensAt, spots, VIEW } from "./spots.ts";

const lens = needDrawing(".glass .lens");
const inside = needDrawing(".glass .lens-in");

const WIDE: [number, number] = [60, VIEW.width - 60];
const HIGH: [number, number] = [60, VIEW.height - 60];
const GIVE = 0.2;

const nearestTo = (point: Point) => {
  const away = (id: FileId) =>
    Math.hypot(spots[id].x - point.x, spots[id].y - point.y);

  let nearest: FileId = files[0].id;

  for (const { id } of files) {
    if (away(id) < away(nearest)) {
      nearest = id;
    }
  }

  return nearest;
};

export const lensOver = (onFile: (id: FileId) => void) => {
  let file: FileId = first;
  let begin: Point = spots[first];

  const glass = movable((point) => {
    const { inside: insideAt, lens: lensIsAt } = lensAt(point);
    lens.style.transform = lensIsAt;
    inside.style.transform = insideAt;
  }, begin);

  const moveTo = (id: FileId, flick?: Point) => {
    file = id;
    glass.send(spots[id], { flick });
  };

  const back = () => {
    moveTo(file);
    onFile(file);
  };

  drag(lens, {
    cancel: back,
    end: (speed) => {
      const pace = inUnits(speed, lens);
      const { x, y } = flung(pace);
      const at = glass.at();
      moveTo(nearestTo({ x: at.x + x, y: at.y + y }), pace);
      onFile(file);
    },
    move: (by) => {
      const { x, y } = inUnits(by, lens);
      glass.place({
        x: resisted(begin.x + x, WIDE, GIVE),
        y: resisted(begin.y + y, HIGH, GIVE),
      });
      onFile(nearestTo(glass.at()));
    },
    start: () => {
      glass.stop();
      begin = glass.at();

      return true;
    },
    tap: back,
  });

  return moveTo;
};
