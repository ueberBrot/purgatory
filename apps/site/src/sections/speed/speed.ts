import { all, need } from "../../scripts/find.ts";

const start = need("[data-race]");
const lanes = all(".race tbody tr");
let runs: Animation[] = [];

const race = (lane: HTMLElement) => {
  const bar = lane.querySelector<HTMLElement>("[data-seconds]");
  lane.classList.remove("finished");

  const run = bar?.animate(
    { clipPath: ["inset(0 100% 0 0)", "inset(0)"] },
    { duration: Number(bar.dataset.seconds) * 1000 }
  );

  run?.addEventListener("finish", () => {
    lane.classList.add("finished");
  });

  return run ?? [];
};

start.addEventListener("click", () => {
  for (const run of runs) {
    run.cancel();
  }

  start.textContent = "Race again";
  runs = lanes.flatMap(race);
});
