export const all = <T extends Element = HTMLElement>(name: string) => [
  ...document.querySelectorAll<T>(name),
];

const found = <T extends Element>(element: T | null, name: string) => {
  if (!element) {
    throw new Error(`The page has no ${name}.`);
  }

  return element;
};

export const need = (name: string) =>
  found(document.querySelector<HTMLElement>(name), name);

export const needDrawing = (name: string) =>
  found(document.querySelector<SVGElement>(name), name);
