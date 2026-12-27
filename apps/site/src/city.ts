import type { ImageMetadata } from "astro";
import { getImage } from "astro:assets";

import type { FileId } from "./webshop.ts";

const drawings = import.meta.glob<ImageMetadata>("./assets/city/*.webp", {
  eager: true,
  import: "default",
});

const QUALITY = 58;

export const drawn = async (name: string, width: number) => {
  const drawing = drawings[`./assets/city/${name}.webp`];

  if (!drawing) {
    throw new Error(`There is no drawing with the name ${name}.`);
  }

  const { attributes, src, srcSet } = await getImage({
    format: "avif",
    quality: QUALITY,
    src: drawing,
    width: Math.min(width, drawing.width),
    widths: [Math.round(width / 2), width].filter(
      (each) => each <= drawing.width
    ),
  });

  return {
    src,
    height: Number(attributes.height),
    srcset: srcSet.attribute,
    width: Number(attributes.width),
  };
};

export const CITY = { height: 880, width: 2000 };

export const roofs: Record<
  FileId,
  { height: number; width: number; x: number; y: number }
> = {
  cart: { height: 346, width: 130, x: 1384, y: 316 },
  legacy: { height: 372, width: 104, x: 704, y: 178 },
  logo: { height: 200, width: 152, x: 486, y: 462 },
  server: { height: 434, width: 140, x: 974, y: 20 },
  test: { height: 326, width: 192, x: 1562, y: 386 },
};
