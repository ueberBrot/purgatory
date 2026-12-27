import { calm } from "../../scripts/calm.ts";
import { need } from "../../scripts/find.ts";
import { keepFocus } from "../../scripts/focus.ts";
import { hold } from "../../scripts/hold.ts";
import { files } from "../../webshop.ts";
import { crackable } from "./crack.ts";

type Step = "accepted" | "changed" | "copied" | "discarded";

const table = need(".table");
const acts = need(".acts");
const status = need(".acts [role=status]");
const run = need("[data-act=run]");
const mirror = crackable(need(".city"));

const says = {
  accepted: "The changes are in your project now, and the copy is gone.",
  changed: `The agent changed ${files.length} files, but only in the copy.`,
  copied: "This is a new copy of your project.",
  discarded: "The copy is gone. Your project did not change.",
} satisfies Record<Step, string>;

const COPY_TIME = 1050;
const CALM_COPY_TIME = 400;
const DOUBLE_CLICK = 500;

let state: Step | "ready" = "ready";
let entered = Number.NEGATIVE_INFINITY;
let work = 0;

const hasCopy = () => state === "changed" || state === "copied";

const enter = (next: Step) => {
  window.clearTimeout(work);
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

  if (state === "ready") {
    enter("changed");
    run.textContent = "Run it again";

    return;
  }

  enter("copied");
  work = window.setTimeout(
    () => {
      enter("changed");
    },
    calm() ? CALM_COPY_TIME : COPY_TIME
  );
});

need("[data-act=accept]").addEventListener("click", () => {
  if (hasCopy()) {
    mirror.mend();
    enter("accepted");
  }
});

hold(need("[data-act=discard]"), {
  done: () => {
    if (hasCopy()) {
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
