const query = window.matchMedia("(prefers-reduced-motion: reduce)");

export const calm = () => query.matches;

export const whenCalmed = (act: () => void) => {
  query.addEventListener("change", () => {
    if (calm()) {
      act();
    }
  });
};
