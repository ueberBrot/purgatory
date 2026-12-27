const SHOWN = 1600;

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
};

for (const box of document.querySelectorAll("[data-code]")) {
  const button = box.querySelector("button");
  const said = box.querySelector("[role=status]");
  const text = box.querySelector("code")?.textContent.trimEnd() ?? "";
  let timer = 0;

  const show = (label: string, message = "") => {
    if (button && said) {
      button.textContent = label;
      button.classList.toggle("done", message === "Copied");
      said.textContent = message;
    }
  };

  const answer = async () => {
    const message = (await copy(text)) ? "Copied" : "Select to copy";
    show(message, message);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      show("Copy");
    }, SHOWN);
  };

  button?.addEventListener("click", () => {
    void answer();
  });
}
