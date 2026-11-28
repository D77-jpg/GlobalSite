// Parent-owned interactions for the script-free iframe. Only operating on trusted storefront markup.
export function installFrameBehaviors(document: Document, zh: boolean) {
  const cleanup: Array<() => void> = [];
  const announce = (count: number) =>
    zh ? `${count} 个产品` : `${count} ${count === 1 ? "product" : "products"}`;
  for (const toolbar of document.querySelectorAll<HTMLElement>(
    "[data-catalog-tools]",
  )) {
    const section = toolbar.closest("section");
    if (!section) continue;
    toolbar.hidden = false;
    const search = toolbar.querySelector<HTMLInputElement>(
      "[data-product-search]",
    );
    const category = toolbar.querySelector<HTMLSelectElement>(
      "[data-category-filter]",
    );
    const status = toolbar.querySelector("[data-filter-status]");
    const placeholder =
      section.querySelector<HTMLElement>("[data-no-products]");
    const filter = () => {
      const q = search?.value.trim().toLowerCase() ?? "";
      const selected = category?.value ?? "";
      let count = 0;
      for (const card of section.querySelectorAll<HTMLElement>(
        "[data-product-card]",
      )) {
        const show =
          (!q || (card.dataset.productName ?? "").toLowerCase().includes(q)) &&
          (!selected || card.dataset.category === selected);
        card.hidden = !show;
        count += Number(show);
      }
      if (status) status.textContent = announce(count);
      if (placeholder) placeholder.hidden = count > 0;
    };
    search?.addEventListener("input", filter);
    category?.addEventListener("change", filter);
    cleanup.push(() => {
      search?.removeEventListener("input", filter);
      category?.removeEventListener("change", filter);
    });
    filter();
  }

  const viewer = document.querySelector<HTMLDialogElement>(
    "dialog[data-lightbox]",
  );
  const stage = viewer?.querySelector<HTMLElement>("[data-lightbox-stage]");
  if (viewer && stage) {
    let trigger: HTMLElement | undefined;
    let views: HTMLElement[] = [];
    let index = 0;
    const selector = "button[data-lightbox-trigger]";
    const draw = () => {
      const entry = views[index];
      if (!entry) return;
      const source = entry.dataset.lightboxSrc ?? "";
      if (
        !/^\/api\/v1\/assets\/[a-f0-9]{24}(?:\?variant=(?:webp|thumb))?$/.test(
          source,
        )
      )
        return;
      const img = document.createElement("img");
      img.src = source;
      img.alt = entry.dataset.lightboxAlt ?? "";
      const legend = document.createElement("figcaption");
      legend.textContent = entry.dataset.lightboxCaption ?? "";
      stage.replaceChildren(img, legend);
    };
    const previous = () => {
      if (views.length) {
        index = (index + views.length - 1) % views.length;
        draw();
      }
    };
    const next = () => {
      if (views.length) {
        index = (index + 1) % views.length;
        draw();
      }
    };
    const close = () => viewer.close();
    const onClose = () => {
      stage.replaceChildren();
      trigger?.focus({ preventScroll: true });
    };
    const click = (e: MouseEvent) => {
      const hit = e.target as Element | null;
      if (hit?.nodeType !== 1) return;
      const button = hit.closest<HTMLElement>(selector);
      if (!button) return;
      const group = button.dataset.lightboxGroup;
      views = Array.from(
        document.querySelectorAll<HTMLElement>(selector),
      ).filter((candidate) => candidate.dataset.lightboxGroup === group);
      trigger = button;
      index = Math.max(0, views.indexOf(button));
      draw();
      if (!viewer.open) viewer.showModal();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        previous();
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      }
    };
    const prevButton = viewer.querySelector("[data-lightbox-prev]");
    const nextButton = viewer.querySelector("[data-lightbox-next]");
    const closeButton = viewer.querySelector("[data-lightbox-close]");
    document.addEventListener("click", click);
    viewer.addEventListener("keydown", key);
    viewer.addEventListener("close", onClose);
    prevButton?.addEventListener("click", previous);
    nextButton?.addEventListener("click", next);
    closeButton?.addEventListener("click", close);
    cleanup.push(() => {
      document.removeEventListener("click", click);
      viewer.removeEventListener("keydown", key);
      viewer.removeEventListener("close", onClose);
      prevButton?.removeEventListener("click", previous);
      nextButton?.removeEventListener("click", next);
      closeButton?.removeEventListener("click", close);
    });
  }
  return () => cleanup.forEach((fn) => fn());
}
