export const keepFocus = (box: HTMLElement, change: () => void) => {
  const inside = box.contains(document.activeElement);
  change();

  if (!inside) {
    return;
  }

  const buttons = [...box.querySelectorAll("button")].filter((button) =>
    button.checkVisibility()
  );

  if (!buttons.some((button) => button === document.activeElement)) {
    box.tabIndex = -1;
    (buttons[0] ?? box).focus({ preventScroll: true });
  }
};
