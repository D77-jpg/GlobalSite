/* One copy of each question and answer. Respect manual choices on rotation. */
(() => {
  const mobile = window.matchMedia("(max-width: 640px)");
  for (const first of document.querySelectorAll("details[data-mobile-faq]")) {
    const sync = () => {
      first.open = mobile.matches;
    };
    sync();
    mobile.addEventListener("change", sync);
    first.parentElement.addEventListener("click", (event) => {
      if (event.target.closest("summary")) mobile.removeEventListener("change", sync);
    });
  }
})();
