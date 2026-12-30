const query = window.matchMedia("(prefers-reduced-motion: reduce)");

export const calm = () => query.matches;
