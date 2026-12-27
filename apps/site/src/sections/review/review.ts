import { all, need } from "../../scripts/find.ts";
import type { FileId } from "../../webshop.ts";
import { isFile } from "../../webshop.ts";
import { lensOver } from "./lens.ts";

const boxes = all<HTMLInputElement>("[data-keep]");
const buttons = all("[data-file-button]");
const command = need(".command code");
const note = need(".command small");

const show = (id: FileId) => {
  for (const button of buttons) {
    button.ariaCurrent = String(button.dataset.fileButton === id);
  }

  for (const each of all("[data-about]")) {
    each.hidden = each.dataset.about !== id;
  }
};

const moveLens = lensOver(show);

for (const button of buttons) {
  button.addEventListener("click", () => {
    const id = button.dataset.fileButton;

    if (isFile(id)) {
      show(id);
      moveLens(id);
    }
  });
}

const commandFor = (kept: string[]) => {
  if (kept.length === boxes.length) {
    return {
      line: "purgatory accept",
      says: "Accepts all changes and deletes the copy.",
    };
  }

  if (kept.length === 0) {
    return {
      line: "purgatory discard",
      says: "Deletes the copy with all its changes.",
    };
  }

  return {
    line: `purgatory accept ${kept.join(" ")}`,
    says: "Accepts these files. The rest stays in the copy.",
  };
};

const showCommand = () => {
  const kept = boxes
    .filter(({ checked }) => checked)
    .map(({ dataset }) => dataset.keep ?? "");

  for (const { checked, dataset } of boxes) {
    for (const roof of all<SVGElement>(`[data-roof=${dataset.roofOf}]`)) {
      roof.classList.toggle("out", !checked);
    }
  }

  const { line, says } = commandFor(kept);

  if (command.textContent !== line) {
    command.textContent = line;
    note.textContent = says;
  }
};

for (const box of boxes) {
  box.addEventListener("change", showCommand);
}

// WARNING: A browser can bring the page back with the boxes as they were, and the command as it was written.
window.addEventListener("pageshow", showCommand);

showCommand();
