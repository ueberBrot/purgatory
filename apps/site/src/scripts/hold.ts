const TIME = 1100;
const KEYS = new Set([" ", "Enter"]);

interface Hold {
  done: () => void;
  press?: (time: number) => void;
  release?: () => void;
}

export const hold = (button: HTMLElement, on: Hold) => {
  let timer = 0;
  button.style.setProperty("--hold", `${TIME}ms`);

  const stop = () => {
    window.clearTimeout(timer);
    timer = 0;
    button.classList.remove("held");
  };

  const release = () => {
    if (timer !== 0) {
      stop();
      on.release?.();
    }
  };

  const press = () => {
    release();
    button.classList.add("held");
    on.press?.(TIME);
    timer = window.setTimeout(() => {
      stop();
      on.done();
    }, TIME);
  };

  button.addEventListener("pointerdown", (event) => {
    if (event.isPrimary && event.button === 0) {
      press();
    }
  });

  button.addEventListener("keydown", (event) => {
    if (KEYS.has(event.key)) {
      event.preventDefault();

      if (!event.repeat) {
        press();
      }
    }
  });

  button.addEventListener("keyup", (event) => {
    if (KEYS.has(event.key)) {
      event.preventDefault();
      release();
    }
  });

  for (const name of ["pointerup", "pointerleave", "pointercancel", "blur"]) {
    button.addEventListener(name, release);
  }

  button.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });

  button.addEventListener("click", (event) => {
    if (event.detail === 0) {
      on.done();
    }
  });
};
