interface Contents extends HTMLElement {
  current: HTMLAnchorElement;
}

const isAtEnd = () =>
  window.scrollY + window.innerHeight >=
  document.documentElement.scrollHeight - 1;

const isInView = (hash: string) => {
  const heading = document.querySelector(`#${CSS.escape(hash.slice(1))}`);

  return heading !== null && heading.getBoundingClientRect().bottom > 0;
};

const markTargetAtEnd = (contents: Contents) => {
  const target = [...contents.querySelectorAll("a")].find(
    ({ hash }) => hash !== "" && hash === location.hash
  );

  if (target && isAtEnd() && isInView(target.hash)) {
    contents.current = target;
  }
};

for (const contents of document.querySelectorAll<Contents>(
  "starlight-toc, mobile-starlight-toc"
)) {
  const markIfOutOfReach = () => {
    markTargetAtEnd(contents);
  };

  window.addEventListener("hashchange", markIfOutOfReach);
  new MutationObserver(markIfOutOfReach).observe(contents, {
    attributeFilter: ["aria-current"],
    subtree: true,
  });
}
