// Static enhancement only. All content and images already exist in the document.
(() => {
  const root = document.querySelector("body.sf-site");
  if (!root) return;
  const all = (parent, selector) =>
    Array.from(parent.querySelectorAll(selector));
  const listen = (node, action) => node.addEventListener("click", action);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (root.classList.contains("sf-overlay")) {
    const paint = () =>
      root.classList.toggle("sf-scrolled", window.scrollY > 32);
    paint();
    window.addEventListener("scroll", paint, { passive: true });
  }
  for (const group of all(root, "[data-sf-tabs]")) {
    const bar = group.querySelector(":scope > .sf-tab-list");
    if (!bar) continue;
    const tabs = all(bar, "a");
    const panels = all(group, ":scope > .sf-panel");
    if (!tabs.length || panels.length !== tabs.length) continue;
    bar.setAttribute("role", "tablist");
    function activate(index) {
      tabs.forEach((tab, i) => {
        const active = i === index;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        panels[i].hidden = !active;
      });
    }
    tabs.forEach((tab, i) => {
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", panels[i].id);
      panels[i].setAttribute("role", "tabpanel");
      panels[i].setAttribute("aria-labelledby", tab.id);
      panels[i].tabIndex = 0;
      listen(tab, (event) => {
        event.preventDefault();
        activate(i);
      });
      tab.addEventListener("keydown", (event) => {
        const step = root.closest("[dir]")?.dir === "rtl" ? -1 : 1;
        const next = {
          ArrowLeft: i - step,
          ArrowRight: i + step,
          Home: 0,
          End: tabs.length - 1,
          " ": i,
        }[event.key];
        if (typeof next !== "number") return;
        event.preventDefault();
        const j = (next + tabs.length) % tabs.length;
        activate(j);
        tabs[j].focus();
      });
    });
    // Deep links, including nested specification anchors, must never target hidden text.
    function follow() {
      const anchor = document.getElementById(location.hash.slice(1));
      if (!anchor) return false;
      const i = panels.findIndex(
        (panel, i) => panel.contains(anchor) || tabs[i] === anchor,
      );
      if (i < 0) return false;
      activate(i);
      return true;
    }
    if (!follow()) activate(0);
    window.addEventListener("hashchange", () => {
      if (follow())
        document.getElementById(location.hash.slice(1))?.scrollIntoView();
    });
  }

  function openDialog(dialog, trigger) {
    dialog.addEventListener("close", () => trigger.focus(), { once: true });
    dialog.showModal();
  }
  for (const close of all(root, "[data-sf-close]"))
    listen(close, () => close.closest("dialog").close());
  for (const catalog of all(root, ".sf-catalog")) {
    const tools = catalog.querySelector(".sf-tools");
    const cards = all(catalog, "[data-product-card]");
    if (!tools || cards.length < 2) continue;
    const models = cards.map((card) => {
      const box = card.querySelector("[data-sf-model]");
      const pairs = JSON.parse(box.dataset.sfRows);
      const rows = new Map();
      for (const [name, ...values] of pairs) {
        const value = values.join(" · ");
        if (!name || !value) continue;
        rows.set(name, rows.has(name) ? rows.get(name) + " / " + value : value);
      }
      const category = box.dataset.sfCategory;
      const facets = [
        category,
        // The category is already a plain chip. Retain its row for comparison.
        ...Array.from(rows)
          .filter(([, value]) => value !== category)
          .map(([key, value]) => key + " · " + value)
          .filter((s) => s.length <= 48),
      ].filter(Boolean);
      return {
        box,
        card,
        rows,
        facets,
        name: box.dataset.sfModel,
        search: [card.dataset.productName, ...facets, box.dataset.sfModel]
          .join(" ")
          .toLowerCase(),
      };
    });
    const search = tools.querySelector("input");
    const facets = tools.querySelector(".sf-facets");
    const counts = new Map();
    for (const model of models)
      for (const value of new Set(model.facets))
        counts.set(value, (counts.get(value) || 0) + 1);
    for (const [label, count] of counts) {
      if (count === models.length || facets.children.length >= 13) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-pressed", "false");
      facets.append(button);
    }
    let active = "";
    const filter = () => {
      const query = search.value.trim().toLowerCase();
      let visible = 0;
      for (const m of models) {
        m.card.hidden = Boolean(
          (active && !m.facets.includes(active)) || !m.search.includes(query),
        );
        if (!m.card.hidden) visible++;
      }
      tools.querySelector("[data-sf-count]").textContent =
        visible + " / " + models.length;
      catalog.querySelector("[data-no-products]").hidden = visible !== 0;
    };
    facets.hidden = facets.children.length === 1;
    all(facets, "button").forEach((button, i) =>
      listen(button, () => {
        active = i ? button.textContent : "";
        for (const b of facets.children)
          b.setAttribute("aria-pressed", String(b === button));
        filter();
      }),
    );
    search.addEventListener("input", filter);
    const views = all(tools, "[data-view]");
    for (const button of views)
      listen(button, () => {
        catalog.classList.toggle("sf-list", button.dataset.view === "list");
        for (const b of views)
          b.setAttribute("aria-pressed", String(button === b));
      });
    const drawer = catalog.querySelector(".sf-compare");
    if (typeof drawer?.showModal === "function") {
      const buttons = all(catalog, "[data-sf-open]");
      const selected = () => models.filter((m) => m.box.checked);
      function sync() {
        const n = selected().length;
        for (const { box } of models) box.disabled = n >= 3 && !box.checked;
        for (const button of buttons) {
          button.disabled = n < 2;
          button.querySelector("span").textContent = n + " / 3";
        }
        catalog.querySelector(".sf-selection").hidden = n === 0;
      }
      for (const { box } of models) {
        box.checked = false;
        box.closest("label").hidden = false;
        box.addEventListener("change", () => {
          if (selected().length > 3) box.checked = false;
          sync();
        });
      }
      listen(catalog.querySelector("[data-sf-clear]"), () => {
        for (const { box } of models) box.checked = false;
        sync();
        search.focus();
      });
      for (const button of buttons)
        listen(button, () => {
          const chosen = selected().slice(0, 3);
          if (chosen.length < 2) return;
          const table = drawer.querySelector("table");
          table.querySelectorAll("thead,tbody").forEach((n) => n.remove());
          function cell(row, tag, text, scope) {
            const el = document.createElement(tag);
            if (scope) el.scope = scope;
            el.textContent = text;
            row.append(el);
          }
          const head = table.createTHead().insertRow();
          cell(head, "th", table.caption.textContent, "col");
          for (const m of chosen) cell(head, "th", m.name, "col");
          const body = table.createTBody();
          const labels = new Set(
            chosen.flatMap((m) => Array.from(m.rows.keys())),
          );
          for (const label of labels) {
            const row = body.insertRow();
            cell(row, "th", label, "row");
            for (const m of chosen) cell(row, "td", m.rows.get(label) || "—");
          }
          openDialog(drawer, button);
        });
      sync();
    } else for (const b of all(catalog, "[data-sf-open]")) b.hidden = true;
    tools.hidden = false;
    filter();
  }
  for (const gallery of all(root, "[data-sf-gallery]")) {
    const stage = gallery.querySelector(".sf-stage");
    const frames = all(stage, "figure");
    const thumbs = all(gallery, "[data-pdp-thumb]");
    const zoom = gallery.querySelector(".sf-zoom");
    const dialog = gallery.querySelector("dialog");
    let current = 0;
    function select(index) {
      current = index;
      frames.forEach((f, i) => (f.hidden = i !== index));
      thumbs.forEach((b, i) =>
        b.setAttribute("aria-pressed", String(i === index)),
      );
    }
    if (thumbs.length === frames.length) {
      gallery.querySelector(".pdp-thumbs").hidden = false;
      thumbs.forEach((b, i) => listen(b, () => select(i)));
      select(0);
    }
    if (typeof dialog?.showModal === "function") {
      zoom.hidden = false;
      function enlarge() {
        // Move the existing node; no replacement URL or downloaded copy.
        const frame = frames[current];
        const next = frame.nextSibling;
        dialog.append(frame);
        dialog.addEventListener(
          "close",
          () => stage.insertBefore(frame, next),
          { once: true },
        );
        openDialog(dialog, zoom);
      }
      listen(zoom, enlarge);
      listen(stage, (e) => {
        if (e.target.closest("figure")) enlarge();
      });
    }
  }
  if (!motion.matches && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          observer.unobserve(entry.target);
          if (!motion.matches) entry.target.classList.add("sf-enter");
        }
    });
    for (const el of all(
      root,
      "main > .b2b-section, main > .section, .editorial-feature, .trust-dossier, .sf-tabs, .engineering-diagram",
    )) {
      if (el.getBoundingClientRect().top >= window.innerHeight)
        observer.observe(el);
    }
    motion.addEventListener("change", () => {
      if (motion.matches) observer.disconnect();
    });
  }
})();
