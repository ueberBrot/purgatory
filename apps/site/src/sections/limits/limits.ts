import { calm } from "../../scripts/calm.ts";
import { all, need } from "../../scripts/find.ts";

const buttons = all(".attempts button");
const said = need("#limits [role=status]");

const appear = (verdict: Element) => {
  if (!calm()) {
    verdict.animate(
      { opacity: [0, 1], translate: ["-0.4rem 0", "0 0"] },
      { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }
    );
  }
};

for (const button of buttons) {
  const attempt = button.closest("li");
  const verdict = attempt?.querySelector(".verdict");
  const output = attempt?.querySelector("pre");

  button.addEventListener("click", () => {
    for (const each of buttons) {
      each.ariaCurrent = String(each === button);
    }

    if (attempt && verdict && output) {
      if (!attempt.matches(".tried")) {
        appear(verdict);
      }

      attempt.classList.add("tried");
      said.textContent = `${verdict.textContent.trim()}. ${output.textContent}`;
    }
  });
}
