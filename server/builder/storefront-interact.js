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

// S66-D: Zero-tracking declarative interaction kit for bespoke storefronts (`body.bespoke-site`).
// Strict CSP safe: DOM-only createElement/textContent, zero dynamic execution, zero browser storage or network I/O.
(() => {
  const root = document.querySelector("body.bespoke-site");
  if (!root) return;
  const all = (parent, selector) =>
    Array.from(parent.querySelectorAll(selector));
  const listen = (node, action) => node.addEventListener("click", action);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Safe Preview Play-Mode guard: keep UI interactions live, block form posts & external jumps.
  if (root.dataset.gsPreviewPlay === "1") {
    root.addEventListener("submit", (event) => event.preventDefault());
    root.addEventListener("click", (event) => {
      const a = event.target?.closest?.("a[href]");
      if (!a) return;
      const href = (a.getAttribute("href") || "").trim();
      if (/^(mailto:|tel:|https?:\/\/)/i.test(href)) event.preventDefault();
    });
  }

  // 1. Sticky / Overlay transparent header scroll state
  for (const header of all(root, '[data-gs-header="overlay"]')) {
    const syncScroll = () =>
      header.classList.toggle("is-scrolled", window.scrollY > 32);
    syncScroll();
    window.addEventListener("scroll", syncScroll, { passive: true });
  }

  // 2. ARIA Tabs (`data-gs-tabs`, `data-gs-tab="<key>"`, `data-gs-panel="<key>"`)
  for (const group of all(root, "[data-gs-tabs]")) {
    const tabs = all(group, "[data-gs-tab]");
    const panels = all(group, "[data-gs-panel]");
    if (!tabs.length || !panels.length) continue;
    const activate = (key) => {
      tabs.forEach((tab, idx) => {
        const active = (tab.getAttribute("data-gs-tab") || String(idx)) === key;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        tab.classList.toggle("is-active", active);
      });
      panels.forEach((panel, idx) => {
        const active =
          (panel.getAttribute("data-gs-panel") || String(idx)) === key;
        panel.setAttribute("role", "tabpanel");
        panel.hidden = !active;
        panel.classList.toggle("is-active", active);
      });
    };
    tabs.forEach((tab, i) => {
      const key = tab.getAttribute("data-gs-tab") || String(i);
      listen(tab, (event) => {
        event.preventDefault();
        activate(key);
      });
      tab.addEventListener("keydown", (event) => {
        const step = root.closest("[dir]")?.dir === "rtl" ? -1 : 1;
        const nextIdx = {
          ArrowLeft: i - step,
          ArrowRight: i + step,
          Home: 0,
          End: tabs.length - 1,
        }[event.key];
        if (typeof nextIdx !== "number") return;
        event.preventDefault();
        const j = (nextIdx + tabs.length) % tabs.length;
        const targetKey = tabs[j].getAttribute("data-gs-tab") || String(j);
        activate(targetKey);
        tabs[j].focus();
      });
    });
    activate(tabs[0].getAttribute("data-gs-tab") || "0");
  }

  // 3. Accordion (`data-gs-accordion` container with `data-gs-accordion-trigger` / `data-gs-accordion-panel` or exclusive `<details>`)
  for (const acc of all(root, "[data-gs-accordion]")) {
    const triggers = all(acc, "[data-gs-accordion-trigger]");
    const panels = all(acc, "[data-gs-accordion-panel]");
    if (triggers.length && triggers.length === panels.length) {
      triggers.forEach((btn, idx) => {
        const expanded = btn.getAttribute("aria-expanded") === "true";
        panels[idx].hidden = !expanded;
        listen(btn, () => {
          const next = btn.getAttribute("aria-expanded") !== "true";
          btn.setAttribute("aria-expanded", String(next));
          panels[idx].hidden = !next;
        });
      });
    } else {
      const detailsList = all(acc, "details");
      detailsList.forEach((item) => {
        item.addEventListener("toggle", () => {
          if (!item.open) return;
          for (const other of detailsList) {
            if (other !== item && other.open) other.open = false;
          }
        });
      });
    }
  }

  // 4. Instant Filter Group (`data-gs-filter-group`, `data-gs-filter-btn="<tag>"`, `data-gs-filter-item="<tags>"`)
  for (const group of all(root, "[data-gs-filter-group]")) {
    const buttons = all(group, "[data-gs-filter-btn]");
    const items = all(group, "[data-gs-filter-item]");
    const counter = group.querySelector("[data-gs-filter-count]");
    if (!buttons.length || !items.length) continue;
    const applyFilter = (tag) => {
      const norm = (tag || "all").trim().toLowerCase();
      let shown = 0;
      for (const item of items) {
        const raw = (item.getAttribute("data-gs-filter-item") || "")
          .toLowerCase()
          .split(/[\s,|]+/)
          .filter(Boolean);
        const match = norm === "all" || norm === "" || raw.includes(norm);
        item.hidden = !match;
        if (match) shown++;
      }
      for (const btn of buttons) {
        const active =
          (btn.getAttribute("data-gs-filter-btn") || "all").trim().toLowerCase() ===
          norm;
        btn.setAttribute("aria-pressed", String(active));
        btn.classList.toggle("is-active", active);
      }
      if (counter) counter.textContent = shown + " / " + items.length;
    };
    buttons.forEach((btn) =>
      listen(btn, () =>
        applyFilter(btn.getAttribute("data-gs-filter-btn") || "all"),
      ),
    );
    applyFilter("all");
  }

  // 5. Up-to-3 Model Compare Drawer (`data-gs-compare-item="<label>"`, `data-gs-compare-open`, `dialog[data-gs-compare-dialog]`)
  const compareItems = all(root, "[data-gs-compare-item]");
  const compareDialog = root.querySelector("dialog[data-gs-compare-dialog]");
  const compareOpeners = all(root, "[data-gs-compare-open]");
  if (
    compareItems.length >= 2 &&
    compareDialog &&
    typeof compareDialog.showModal === "function"
  ) {
    const selected = new Set();
    const syncCompare = () => {
      for (const btn of compareOpeners) {
        btn.disabled = selected.size < 2;
        const countEl = btn.querySelector("[data-gs-compare-count]");
        if (countEl) countEl.textContent = selected.size + " / 3";
      }
    };
    compareItems.forEach((el) => {
      listen(el, () => {
        if (selected.has(el)) {
          selected.delete(el);
          el.setAttribute("aria-pressed", "false");
          el.classList.remove("is-selected");
        } else if (selected.size < 3) {
          selected.add(el);
          el.setAttribute("aria-pressed", "true");
          el.classList.add("is-selected");
        }
        syncCompare();
      });
    });
    for (const closeBtn of all(compareDialog, "[data-gs-dialog-close]")) {
      listen(closeBtn, () => compareDialog.close());
    }
    compareOpeners.forEach((btn) => {
      listen(btn, () => {
        const chosen = Array.from(selected).slice(0, 3);
        if (chosen.length < 2) return;
        const table = compareDialog.querySelector("table");
        if (table) {
          table.querySelectorAll("thead,tbody").forEach((n) => n.remove());
          const headRow = table.createTHead().insertRow();
          const h0 = document.createElement("th");
          h0.scope = "col";
          h0.textContent = "Model";
          headRow.append(h0);
          for (const item of chosen) {
            const th = document.createElement("th");
            th.scope = "col";
            th.textContent =
              item.getAttribute("data-gs-compare-item") || item.textContent || "";
            headRow.append(th);
          }
          const tbody = table.createTBody();
          const specRow = tbody.insertRow();
          const labelCell = document.createElement("th");
          labelCell.scope = "row";
          labelCell.textContent = "Summary";
          specRow.append(labelCell);
          for (const item of chosen) {
            const td = document.createElement("td");
            td.textContent =
              item.getAttribute("data-gs-compare-specs") || "—";
            specRow.append(td);
          }
        }
        compareDialog.showModal();
      });
    });
    syncCompare();
  }

  // 6. Gallery Thumbnail Switcher & Safe <dialog> Lightbox
  for (const gallery of all(root, "[data-gs-gallery]")) {
    const slides = all(gallery, "[data-gs-slide]");
    const thumbs = all(gallery, "[data-gs-thumb]");
    const selectSlide = (idx) => {
      slides.forEach((s, i) => (s.hidden = i !== idx));
      thumbs.forEach((t, i) => {
        t.setAttribute("aria-pressed", String(i === idx));
        t.classList.toggle("is-active", i === idx);
      });
    };
    if (slides.length && thumbs.length === slides.length) {
      thumbs.forEach((t, i) => listen(t, () => selectSlide(i)));
      selectSlide(0);
    }
    const lightboxTriggers = all(gallery, "[data-gs-lightbox]");
    if (lightboxTriggers.length) {
      let dialog = gallery.querySelector("dialog[data-gs-lightbox-dialog]");
      if (!dialog) {
        dialog = document.createElement("dialog");
        dialog.setAttribute("data-gs-lightbox-dialog", "true");
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.textContent = "Close";
        closeBtn.setAttribute("data-gs-dialog-close", "true");
        listen(closeBtn, () => dialog.close());
        dialog.append(closeBtn);
        gallery.append(dialog);
      }
      if (typeof dialog.showModal === "function") {
        lightboxTriggers.forEach((trigger) => {
          listen(trigger, () => {
            const img = trigger.matches("img")
              ? trigger
              : trigger.querySelector("img");
            if (!img) return;
            const prev = dialog.querySelector("img[data-gs-lightbox-clone]");
            if (prev) prev.remove();
            const clone = img.cloneNode(false);
            clone.setAttribute("data-gs-lightbox-clone", "true");
            dialog.append(clone);
            dialog.showModal();
          });
        });
      }
    }
  }

  // 7. Gentle Scroll Reveal (`data-gs-reveal`)
  const reveals = all(root, "[data-gs-reveal]");
  if (reveals.length) {
    if (motion.matches || !("IntersectionObserver" in window)) {
      reveals.forEach((el) => el.classList.add("is-visible"));
    } else {
      const obs = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add("is-visible");
              obs.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.08 },
      );
      reveals.forEach((el) => obs.observe(el));
      motion.addEventListener("change", () => {
        if (motion.matches) {
          obs.disconnect();
          reveals.forEach((el) => el.classList.add("is-visible"));
        }
      });
    }
  }

  // 8. Mobile Navigation Drawer (`data-gs-nav-toggle`, `data-gs-nav-drawer`, `data-gs-nav-close`)
  const navToggles = all(root, "[data-gs-nav-toggle]");
  const navDrawers = all(root, "[data-gs-nav-drawer]");
  if (navToggles.length && navDrawers.length) {
    let activeToggle = null;
    const resolveDrawer = (toggle) => {
      const targetId = toggle.getAttribute("aria-controls") || toggle.getAttribute("data-gs-nav-toggle");
      if (targetId && targetId !== "true") {
        const byId = document.getElementById(targetId);
        if (byId && byId.hasAttribute("data-gs-nav-drawer")) return byId;
      }
      return navDrawers[0];
    };
    const closeAll = (restoreFocus) => {
      for (const drawer of navDrawers) {
        drawer.hidden = true;
        drawer.classList.remove("is-open");
      }
      for (const btn of navToggles) {
        btn.setAttribute("aria-expanded", "false");
        btn.classList.remove("is-open");
      }
      delete root.dataset.gsNavOpen;
      if (restoreFocus && activeToggle && typeof activeToggle.focus === "function") {
        activeToggle.focus();
      }
      activeToggle = null;
    };
    navToggles.forEach((btn) => {
      btn.setAttribute("aria-expanded", "false");
      listen(btn, () => {
        const drawer = resolveDrawer(btn);
        if (!drawer) return;
        const willOpen = drawer.hidden;
        closeAll(false);
        if (willOpen) {
          drawer.hidden = false;
          drawer.classList.add("is-open");
          btn.setAttribute("aria-expanded", "true");
          btn.classList.add("is-open");
          root.dataset.gsNavOpen = "1";
          activeToggle = btn;
          const focusTarget =
            drawer.querySelector("[data-gs-nav-close], a[href], button") || drawer;
          if (typeof focusTarget.focus === "function") focusTarget.focus();
        }
      });
    });
    navDrawers.forEach((drawer) => {
      // Portal drawer to body root so ancestor header backdrop-filter/transform/overflow never clips fixed inset:0
      if (drawer.parentElement && drawer.parentElement !== root) {
        root.appendChild(drawer);
      }
      drawer.hidden = true;
      for (const closeBtn of all(drawer, "[data-gs-nav-close]")) {
        listen(closeBtn, () => closeAll(true));
      }
      for (const link of all(drawer, "a[href]")) {
        listen(link, () => closeAll(false));
      }
      listen(drawer, (event) => {
        if (event.target === drawer) closeAll(true);
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && root.dataset.gsNavOpen === "1") {
        closeAll(true);
      }
    });
  }
})();
