export const all = <T extends Element = HTMLElement>(name: string) => [
  ...document.querySelectorAll<T>(name),
];

const missing = (name: string) => new Error(`The page has no ${name}.`);

export const need = (name: string) => {
  const element = document.querySelector<HTMLElement>(name);

  if (!element) {
    throw missing(name);
  }

  return element;
};

export const needDrawing = (name: string) => {
  const element = document.querySelector<SVGElement>(name);

  if (!element) {
    throw missing(name);
  }

  return element;
};
