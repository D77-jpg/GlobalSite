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

// S66-D / S69-A: Zero-tracking declarative kinetic & interactive runtime for bespoke storefronts (`body.bespoke-site`).
// Strict CSP safe: DOM-only APIs, zero dynamic script execution or raw markup injection, zero browser storage or network I/O, 60fps rAF motion with reduced-motion fallback.
(() => {
  const root = document.querySelector("body.bespoke-site");
  if (!root) return;
  const all = (parent, selector) =>
    Array.from(parent.querySelectorAll(selector));
  const listen = (node, action) => node.addEventListener("click", action);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  // Mark progressive-enhancement active so CSS reveal/crossfade transitions engage only when runtime is running.
  root.dataset.gsJs = "1";

  // Safe Preview Play-Mode guard: keep UI interactions live, allow #anchor jumps, block form posts & external jumps.
  if (root.dataset.gsPreviewPlay === "1") {
    root.addEventListener("submit", (event) => event.preventDefault());
    root.addEventListener("click", (event) => {
      const a = event.target?.closest?.("a[href]");
      if (!a) return;
      const href = (a.getAttribute("href") || "").trim();
      if (/^(mailto:|tel:|https?:\/\/)/i.test(href)) {
        event.preventDefault();
        return;
      }
      if (href.startsWith("/") && !href.startsWith("/#")) {
        event.preventDefault();
      }
    });
  }

  // 1. Sticky / Overlay transparent header scroll state + top reading progress bar
  const overlayHeaders = all(root, '[data-gs-header="overlay"]');
  const progressBars = all(root, "[data-gs-scroll-progress]");
  const parallaxEls = all(root, "[data-gs-parallax]");
  const scaleScrollEls = all(root, "[data-gs-scale-scroll]");

  for (const el of parallaxEls) {
    const raw = parseFloat(el.getAttribute("data-gs-parallax") || "");
    if (Number.isFinite(raw) && raw !== 0) {
      el.style.setProperty("--gs-parallax-range", `${clamp(raw, -160, 160)}px`);
    }
  }

  let scrollTicking = false;
  const syncScrollChoreography = () => {
    scrollTicking = false;
    const y = window.scrollY || window.pageYOffset || 0;
    const docMax = Math.max(
      1,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const ratio = clamp(y / docMax, 0, 1);

    for (const header of overlayHeaders) {
      header.classList.toggle("is-scrolled", y > 28);
    }
    for (const bar of progressBars) {
      bar.style.setProperty("--gs-scroll", ratio.toFixed(4));
    }
    if (motion.matches) return;

    const vh = window.innerHeight || 900;
    for (const el of parallaxEls) {
      const r = el.getBoundingClientRect();
      if (r.bottom < -120 || r.top > vh + 120) continue;
      const p = clamp((vh - r.top) / (vh + r.height), 0, 1);
      el.style.setProperty("--gs-p", p.toFixed(4));
    }
    for (const el of scaleScrollEls) {
      const r = el.getBoundingClientRect();
      if (r.bottom < -120 || r.top > vh + 120) continue;
      const p = clamp((vh - r.top) / (vh + r.height), 0, 1);
      el.style.setProperty("--gs-p", p.toFixed(4));
    }
  };
  const requestScrollSync = () => {
    if (!scrollTicking) {
      scrollTicking = true;
      window.requestAnimationFrame(syncScrollChoreography);
    }
  };
  if (
    overlayHeaders.length ||
    progressBars.length ||
    parallaxEls.length ||
    scaleScrollEls.length
  ) {
    syncScrollChoreography();
    window.addEventListener("scroll", requestScrollSync, { passive: true });
    window.addEventListener("resize", requestScrollSync, { passive: true });
  }

  // 2. ARIA Tabs with optional sliding active indicator (`data-gs-tabs`, `data-gs-tab`, `data-gs-panel`, `data-gs-tab-indicator`)
  for (const group of all(root, "[data-gs-tabs]")) {
    const tabs = all(group, "[data-gs-tab]");
    const panels = all(group, "[data-gs-panel]");
    const indicator = group.querySelector("[data-gs-tab-indicator]");
    if (!tabs.length || !panels.length) continue;
    const syncIndicator = (activeTab) => {
      if (!indicator || !activeTab) return;
      const parent = indicator.parentElement;
      if (!parent) return;
      const pr = parent.getBoundingClientRect();
      const tr = activeTab.getBoundingClientRect();
      indicator.style.setProperty("--gs-ind-x", `${Math.round(tr.left - pr.left)}px`);
      indicator.style.setProperty("--gs-ind-w", `${Math.round(tr.width)}px`);
      indicator.style.setProperty("--gs-ind-y", `${Math.round(tr.top - pr.top)}px`);
      indicator.style.setProperty("--gs-ind-h", `${Math.round(tr.height)}px`);
    };
    const activate = (key) => {
      let activeTab = null;
      tabs.forEach((tab, idx) => {
        const active = (tab.getAttribute("data-gs-tab") || String(idx)) === key;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        tab.classList.toggle("is-active", active);
        if (active) activeTab = tab;
      });
      panels.forEach((panel, idx) => {
        const active =
          (panel.getAttribute("data-gs-panel") || String(idx)) === key;
        panel.setAttribute("role", "tabpanel");
        panel.hidden = !active;
        panel.classList.toggle("is-active", active);
      });
      syncIndicator(activeTab);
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
    if (indicator) {
      window.addEventListener("resize", () => {
        const active = tabs.find((t) => t.classList.contains("is-active"));
        syncIndicator(active || tabs[0]);
      });
    }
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
        item.classList.toggle("is-filtered-in", match);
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
      slides.forEach((s, i) => {
        s.hidden = i !== idx;
        s.classList.toggle("is-active", i === idx);
      });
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

  // 7. Scroll Reveal & Staggered Choreography (`data-gs-reveal`, `data-gs-stagger`)
  const reveals = all(root, "[data-gs-reveal], [data-gs-stagger]");
  for (const group of all(root, "[data-gs-stagger]")) {
    Array.from(group.children).forEach((child, idx) => {
      child.style.setProperty("--gs-i", String(Math.min(idx, 10)));
    });
  }
  if (reveals.length) {
    const showAll = () => reveals.forEach((el) => el.classList.add("is-visible"));
    if (motion.matches || !("IntersectionObserver" in window)) {
      showAll();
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
        { threshold: 0.08, rootMargin: "0px 0px -4% 0px" },
      );
      reveals.forEach((el) => {
        const delay = parseInt(el.getAttribute("data-gs-delay") || "", 10);
        if (Number.isFinite(delay) && delay > 0) {
          el.style.setProperty("--gs-delay", `${Math.min(delay, 900)}ms`);
        }
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.92 && rect.bottom > 0) {
          el.classList.add("is-visible");
        } else {
          obs.observe(el);
        }
      });
      motion.addEventListener("change", () => {
        if (motion.matches) {
          obs.disconnect();
          showAll();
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
      const targetId =
        toggle.getAttribute("aria-controls") ||
        toggle.getAttribute("data-gs-nav-toggle");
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

  // 9. S69-A Animated Metric Count-Up (`data-gs-countup`) — preserves exact confirmed fact text, animates numeric token smoothly.
  const countEls = all(root, "[data-gs-countup]");
  if (countEls.length && !motion.matches && "IntersectionObserver" in window) {
    const animateCount = (el) => {
      if (el.dataset.gsCounted === "1") return;
      el.dataset.gsCounted = "1";
      const original = el.textContent || "";
      const match = original.match(/(\d[\d,]*(?:\.\d+)?)/);
      if (!match) return;
      const rawNum = match[1];
      const target = Number(rawNum.replace(/,/g, ""));
      if (!Number.isFinite(target) || target <= 0) return;
      const hasComma = rawNum.includes(",");
      const decimals = (rawNum.split(".")[1] || "").length;
      const prefix = original.slice(0, match.index);
      const suffix = original.slice((match.index || 0) + rawNum.length);
      const duration = 950;
      const t0 = performance.now();
      const format = (val) => {
        const fixed = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
        if (!hasComma) return fixed;
        const parts = fixed.split(".");
        parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        return parts.join(".");
      };
      const tick = (now) => {
        const p = clamp((now - t0) / duration, 0, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = p >= 1 ? original : `${prefix}${format(target * eased)}${suffix}`;
        if (p < 1) window.requestAnimationFrame(tick);
      };
      window.requestAnimationFrame(tick);
    };
    const countObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            animateCount(entry.target);
            countObs.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.25 },
    );
    countEls.forEach((el) => countObs.observe(el));
  }

  // 10. S69-A Cursor Spotlight Glow (`data-gs-spotlight`) & Subtle 3D Tilt (`data-gs-tilt`)
  if (!motion.matches && window.matchMedia("(pointer: fine)").matches) {
    for (const card of all(root, "[data-gs-spotlight]")) {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--gs-mx", `${(e.clientX - r.left).toFixed(1)}px`);
        card.style.setProperty("--gs-my", `${(e.clientY - r.top).toFixed(1)}px`);
        card.style.setProperty("--gs-spot-on", "1");
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--gs-spot-on", "0");
      });
    }
    for (const card of all(root, "[data-gs-tilt]")) {
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        const nx = clamp((e.clientX - r.left) / Math.max(1, r.width) - 0.5, -0.5, 0.5);
        const ny = clamp((e.clientY - r.top) / Math.max(1, r.height) - 0.5, -0.5, 0.5);
        card.style.setProperty("--gs-rx", `${(-ny * 7).toFixed(2)}deg`);
        card.style.setProperty("--gs-ry", `${(nx * 7).toFixed(2)}deg`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--gs-rx", "0deg");
        card.style.setProperty("--gs-ry", "0deg");
      });
    }
  }

  // 11. S69-A Sticky Scroll Storytelling (`data-gs-sticky-story`, `data-gs-story-step="<key>"`, `data-gs-story-media="<key>"`)
  for (const story of all(root, "[data-gs-sticky-story]")) {
    const steps = all(story, "[data-gs-story-step]");
    const medias = all(story, "[data-gs-story-media]");
    if (!steps.length || !medias.length) continue;
    const setActive = (key) => {
      steps.forEach((st, idx) => {
        const match = (st.getAttribute("data-gs-story-step") || String(idx)) === key;
        st.classList.toggle("is-active", match);
        st.setAttribute("aria-current", match ? "step" : "false");
      });
      medias.forEach((md, idx) => {
        const match = (md.getAttribute("data-gs-story-media") || String(idx)) === key;
        md.classList.toggle("is-active", match);
        md.setAttribute("aria-hidden", String(!match));
      });
    };
    steps.forEach((st, idx) => {
      const key = st.getAttribute("data-gs-story-step") || String(idx);
      listen(st, () => setActive(key));
    });
    if ("IntersectionObserver" in window) {
      const storyObs = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const key = entry.target.getAttribute("data-gs-story-step") || "0";
              setActive(key);
            }
          }
        },
        { rootMargin: "-32% 0px -48% 0px", threshold: 0.05 },
      );
      steps.forEach((st) => storyObs.observe(st));
    }
    setActive(steps[0].getAttribute("data-gs-story-step") || "0");
  }

  // 12. S69-A Interactive Product / Engineering Anatomy Hotspots (`data-gs-hotspots`, `data-gs-pin="<key>"`, `data-gs-x`, `data-gs-y`, `data-gs-pin-card="<key>"`)
  for (const stage of all(root, "[data-gs-hotspots]")) {
    const pins = all(stage, "[data-gs-pin]");
    const cards = all(stage, "[data-gs-pin-card]");
    if (!pins.length || !cards.length) continue;
    pins.forEach((pin) => {
      const x = parseFloat(pin.getAttribute("data-gs-x") || "50");
      const y = parseFloat(pin.getAttribute("data-gs-y") || "50");
      if (Number.isFinite(x)) pin.style.setProperty("--gs-x", `${clamp(x, 6, 94)}%`);
      if (Number.isFinite(y)) pin.style.setProperty("--gs-y", `${clamp(y, 8, 92)}%`);
    });
    const selectPin = (key) => {
      pins.forEach((pin, idx) => {
        const active = (pin.getAttribute("data-gs-pin") || String(idx)) === key;
        pin.classList.toggle("is-active", active);
        pin.setAttribute("aria-expanded", String(active));
      });
      cards.forEach((card, idx) => {
        const active = (card.getAttribute("data-gs-pin-card") || String(idx)) === key;
        card.hidden = !active;
        card.classList.toggle("is-active", active);
      });
    };
    pins.forEach((pin, idx) => {
      const key = pin.getAttribute("data-gs-pin") || String(idx);
      listen(pin, () => selectPin(key));
      pin.addEventListener("pointerenter", () => {
        if (window.matchMedia("(pointer: fine)").matches) selectPin(key);
      });
    });
    selectPin(pins[0].getAttribute("data-gs-pin") || "0");
  }

  // 13. S69-A Interactive Finish / Material / Colorway Swatch Studio (`data-gs-swatch-group`, `data-gs-swatch="<key>"`, `data-gs-swatch-media="<key>"`, `data-gs-swatch-panel="<key>"`)
  for (const group of all(root, "[data-gs-swatch-group]")) {
    const swatches = all(group, "[data-gs-swatch]");
    const medias = all(group, "[data-gs-swatch-media]");
    const panels = all(group, "[data-gs-swatch-panel]");
    if (!swatches.length) continue;
    const selectSwatch = (key) => {
      swatches.forEach((btn, idx) => {
        const active = (btn.getAttribute("data-gs-swatch") || String(idx)) === key;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", String(active));
      });
      medias.forEach((md, idx) => {
        const active = (md.getAttribute("data-gs-swatch-media") || String(idx)) === key;
        md.classList.toggle("is-active", active);
        md.setAttribute("aria-hidden", String(!active));
      });
      panels.forEach((panel, idx) => {
        const active = (panel.getAttribute("data-gs-swatch-panel") || String(idx)) === key;
        panel.hidden = !active;
        panel.classList.toggle("is-active", active);
      });
    };
    swatches.forEach((btn, idx) => {
      const key = btn.getAttribute("data-gs-swatch") || String(idx);
      listen(btn, () => selectSwatch(key));
    });
    selectSwatch(swatches[0].getAttribute("data-gs-swatch") || "0");
  }

  // 14. S69-A Draggable Before/After Comparison Slider (`data-gs-compare-slider`, `data-gs-compare-handle`)
  for (const slider of all(root, "[data-gs-compare-slider]")) {
    let handle = slider.querySelector("[data-gs-compare-handle]");
    if (!handle) {
      handle = document.createElement("button");
      handle.type = "button";
      handle.setAttribute("data-gs-compare-handle", "true");
      handle.setAttribute("aria-label", "Drag to compare");
      slider.append(handle);
    }
    let ratio = clamp(
      parseFloat(slider.getAttribute("data-gs-split") || "0.5") || 0.5,
      0.06,
      0.94,
    );
    const applySplit = (next) => {
      ratio = clamp(next, 0.06, 0.94);
      slider.style.setProperty("--gs-split", ratio.toFixed(4));
      handle.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
      handle.setAttribute("role", "slider");
      handle.setAttribute("aria-valuemin", "6");
      handle.setAttribute("aria-valuemax", "94");
    };
    applySplit(ratio);
    let dragging = false;
    const updateFromClientX = (clientX) => {
      const r = slider.getBoundingClientRect();
      if (r.width <= 0) return;
      applySplit((clientX - r.left) / r.width);
    };
    slider.addEventListener("pointerdown", (e) => {
      dragging = true;
      slider.setPointerCapture?.(e.pointerId);
      updateFromClientX(e.clientX);
    });
    slider.addEventListener("pointermove", (e) => {
      if (dragging) updateFromClientX(e.clientX);
    });
    const endDrag = () => {
      dragging = false;
    };
    slider.addEventListener("pointerup", endDrag);
    slider.addEventListener("pointercancel", endDrag);
    handle.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        applySplit(ratio - 0.05);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        applySplit(ratio + 0.05);
      }
    });
  }

  // 15. S69-A Seamless Kinetic Marquee (`data-gs-marquee`, `data-gs-marquee-track`) & Draggable Horizontal Rail (`data-gs-rail`)
  for (const marquee of all(root, "[data-gs-marquee]")) {
    const track = marquee.querySelector("[data-gs-marquee-track]");
    if (!track || track.dataset.gsCloned === "1" || motion.matches) continue;
    const originals = Array.from(track.children);
    if (!originals.length) continue;
    track.dataset.gsCloned = "1";
    for (const item of originals) {
      const clone = item.cloneNode(true);
      clone.setAttribute("aria-hidden", "true");
      track.append(clone);
    }
  }

  for (const rail of all(root, "[data-gs-rail]")) {
    const track = rail.querySelector("[data-gs-rail-track]");
    if (!track) continue;
    const prevBtn = rail.querySelector("[data-gs-rail-prev]");
    const nextBtn = rail.querySelector("[data-gs-rail-next]");
    const step = () => Math.max(260, Math.round(track.clientWidth * 0.72));
    if (prevBtn) {
      listen(prevBtn, () =>
        track.scrollBy({ left: -step(), behavior: motion.matches ? "auto" : "smooth" }),
      );
    }
    if (nextBtn) {
      listen(nextBtn, () =>
        track.scrollBy({ left: step(), behavior: motion.matches ? "auto" : "smooth" }),
      );
    }
    let down = false;
    let startX = 0;
    let startScroll = 0;
    track.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      down = true;
      startX = e.clientX;
      startScroll = track.scrollLeft;
      track.classList.add("is-dragging");
      track.setPointerCapture?.(e.pointerId);
    });
    track.addEventListener("pointermove", (e) => {
      if (!down) return;
      track.scrollLeft = startScroll - (e.clientX - startX);
    });
    const stopRail = () => {
      down = false;
      track.classList.remove("is-dragging");
    };
    track.addEventListener("pointerup", stopRail);
    track.addEventListener("pointercancel", stopRail);
  }

  // 16. S69-A Declarative B2B Scope Estimator (`data-gs-estimator`, `data-gs-est-option="<key>"`, `data-gs-est-result="<key>"`, `data-gs-est-apply`)
  for (const est of all(root, "[data-gs-estimator]")) {
    const opts = all(est, "[data-gs-est-option]");
    const results = all(est, "[data-gs-est-result]");
    const applyBtn = est.querySelector("[data-gs-est-apply]");
    if (!opts.length) continue;
    let activeKey = opts[0].getAttribute("data-gs-est-option") || "0";
    let activeSummary = "";
    const selectOpt = (key) => {
      activeKey = key;
      opts.forEach((btn, idx) => {
        const match = (btn.getAttribute("data-gs-est-option") || String(idx)) === key;
        btn.classList.toggle("is-active", match);
        btn.setAttribute("aria-pressed", String(match));
      });
      results.forEach((res, idx) => {
        const match = (res.getAttribute("data-gs-est-result") || String(idx)) === key;
        res.hidden = !match;
        res.classList.toggle("is-active", match);
        if (match) activeSummary = (res.textContent || "").replace(/\s+/g, " ").trim();
      });
    };
    opts.forEach((btn, idx) => {
      const key = btn.getAttribute("data-gs-est-option") || String(idx);
      listen(btn, () => selectOpt(key));
    });
    if (applyBtn) {
      listen(applyBtn, () => {
        const inquiryMount = root.querySelector(".gs-inquiry-shell");
        if (!inquiryMount) return;
        const details = inquiryMount.querySelector("details.inquiry-preview");
        if (details && !details.open) details.open = true;
        const textarea = inquiryMount.querySelector("textarea");
        if (textarea && activeSummary) {
          const note = `[Selected programme: ${activeKey}] ${activeSummary}`;
          if (!textarea.value.includes(note)) {
            textarea.value = textarea.value ? `${textarea.value}\n${note}` : note;
          }
        }
        inquiryMount.scrollIntoView({
          behavior: motion.matches ? "auto" : "smooth",
          block: "start",
        });
      });
    }
    selectOpt(activeKey);
  }
})();
