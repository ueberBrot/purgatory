import { need } from "../../scripts/find.ts";
import { keepFocus } from "../../scripts/focus.ts";
import { hold } from "../../scripts/hold.ts";
import { files } from "../../webshop.ts";
import { crackable } from "./crack.ts";

type Step = "accepted" | "changed" | "discarded";

const table = need(".table");
const acts = need(".acts");
const status = need(".acts [role=status]");
const run = need("[data-act=run]");
const mirror = crackable(need(".city"));

const says = {
  accepted: "The changes are in your project now, and the copy is gone.",
  changed: `The agent changed ${files.length} files, but only in the copy.`,
  discarded: "The copy is gone. Your project did not change.",
} satisfies Record<Step, string>;

const MIRROR_BACK = 300;
const DOUBLE_CLICK = 500;

let state: Step | "ready" = "ready";
let entered = Number.NEGATIVE_INFINITY;

const enter = (next: Step) => {
  keepFocus(acts, () => {
    state = next;
    entered = performance.now();
    table.dataset.state = next;
    status.textContent = says[next];
  });
};

run.addEventListener("click", () => {
  if (performance.now() - entered < DOUBLE_CLICK) {
    return;
  }

  mirror.mend();
  table.style.setProperty(
    "--again",
    `${state === "ready" ? 0 : MIRROR_BACK}ms`
  );
  run.textContent = "Run it again";
  enter("changed");
});

need("[data-act=accept]").addEventListener("click", () => {
  if (state === "changed") {
    mirror.mend();
    enter("accepted");
  }
});

hold(need("[data-act=discard]"), {
  done: () => {
    if (state === "changed") {
      mirror.shatter();
      enter("discarded");
    }
  },
  press: mirror.press,
  release: mirror.release,
});

acts.addEventListener("keydown", (event) => {
  if (event.repeat && event.key !== "Tab") {
    event.preventDefault();
  }
});
