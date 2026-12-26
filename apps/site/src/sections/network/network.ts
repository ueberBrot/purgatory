import { drag, resisted } from "../../scripts/drag.ts";
import { all, need } from "../../scripts/find.ts";
import { movable } from "../../scripts/spring.ts";

const gate = need(".gate");
const hand = need(".gate .hand");
const button = need(".lift button");
const act = need(".lift [data-act]");
const state = need(".lift .state");

const TRAVEL = 0.38;
const GIVE = 0.1;
const FLICK = 400;
const PASSES = 0.5;

let open = false;
let height = 0;
let begin = 0;

const show = (isOpen: boolean) => {
  act.textContent = isOpen ? "Lower the gate" : "Raise the gate";
  state.textContent = isOpen ? "allowed" : "blocked";
  state.classList.toggle("open", isOpen);

  for (const each of all("[data-net]")) {
    each.hidden = each.dataset.net !== (isOpen ? "allowed" : "blocked");
  }
};

const grid = movable(({ y }) => {
  height = y;
  gate.style.setProperty("--rise", String(y));
});

const set = (to: boolean, flick?: number) => {
  open = to;
  show(open);
  grid.send(
    { x: 0, y: open ? 1 : 0 },
    {
      damping: open ? 24 : 30,
      flick: flick === undefined ? flick : { x: 0, y: flick },
      rest: 0.002,
      stiffness: open ? 150 : 230,
    }
  );
};

const travel = () => hand.parentElement?.clientHeight ?? 1;

drag(hand, {
  cancel: () => {
    set(open);
  },
  end: ({ y }) => {
    const wish = Math.abs(y) > FLICK ? y < 0 : height > PASSES;
    set(wish, -y / (travel() * TRAVEL));
  },
  move: (by) => {
    const wish = begin - by.y / (travel() * TRAVEL);
    grid.place({ x: 0, y: resisted(wish, [0, 1], GIVE) });
    show(height > PASSES);
  },
  start: () => {
    grid.stop();
    begin = height;

    return true;
  },
  tap: () => {
    set(!open);
  },
});

button.addEventListener("click", () => {
  set(!open);
});
