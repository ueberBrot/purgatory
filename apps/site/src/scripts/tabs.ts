const move = (key: string, at: number, count: number) => {
  switch (key) {
    case "ArrowLeft": {
      return (at + count - 1) % count;
    }

    case "ArrowRight": {
      return (at + 1) % count;
    }

    case "End": {
      return count - 1;
    }

    case "Home": {
      return 0;
    }

    default: {
      return -1;
    }
  }
};

const panelOf = (tab: HTMLElement) =>
  document.querySelector<HTMLElement>(`#${tab.getAttribute("aria-controls")}`);

const lightOver = (list: HTMLElement, all: HTMLElement[]) => {
  const light = document.createElement("div");
  light.className = "light";
  light.ariaHidden = "true";

  for (const { textContent } of all) {
    const name = document.createElement("span");
    name.textContent = textContent.trim();
    light.append(name);
  }

  list.append(light);
  list.classList.add("lit");

  return (tab: HTMLElement, moves: boolean) => {
    const left = tab.offsetLeft - light.offsetLeft;
    const right = light.offsetWidth - left - tab.offsetWidth;
    light.classList.toggle("moves", moves);
    light.style.setProperty("--left", `${left}px`);
    light.style.setProperty("--right", `${right}px`);
  };
};

export const tabs = (list: HTMLElement) => {
  const all = [...list.querySelectorAll<HTMLElement>("[role=tab]")];
  const shine = lightOver(list, all);

  new ResizeObserver(() => {
    const chosen = all.find((tab) => tab.ariaSelected === "true");

    if (chosen) {
      shine(chosen, false);
    }
  }).observe(list);

  const choose = (chosen: HTMLElement, moves: boolean) => {
    shine(chosen, moves);

    for (const tab of all) {
      const panel = panelOf(tab);
      tab.setAttribute("aria-selected", String(tab === chosen));
      tab.tabIndex = tab === chosen ? 0 : -1;

      if (panel) {
        panel.hidden = tab !== chosen;
      }
    }
  };

  for (const [at, tab] of all.entries()) {
    tab.addEventListener("click", ({ detail }) => {
      choose(tab, detail > 0);
    });
    tab.addEventListener("keydown", (event) => {
      const next = all[move(event.key, at, all.length)];

      if (next) {
        event.preventDefault();
        choose(next, false);
        next.focus();
      }
    });
  }
};
