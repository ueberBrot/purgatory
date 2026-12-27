export const whenSeen = (element: Element, seen: () => void) => {
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) {
        observer.disconnect();
        seen();
      }
    },
    { rootMargin: "0px 0px -8% 0px" }
  );

  observer.observe(element);
};
