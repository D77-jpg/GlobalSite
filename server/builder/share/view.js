(() => {
  const zh = navigator.language.startsWith("zh");
  const t = (cn, en) => (zh ? cn : en);
  document.documentElement.lang = zh ? "zh-CN" : "en";
  const q = (selector) => document.querySelector(selector);
  const token = location.hash.slice(1);
  const frame = q("iframe"),
    pages = q("#page"),
    form = q("form"),
    text = q("textarea"),
    toggle = q("#toggle"),
    send = q("#send"),
    state = q("#state"),
    message = q("#message");
  let selected = 0,
    closed = false,
    busy = false,
    sheet,
    timer;
  const drafts = new Map();
  const unavailable = t(
    "该预览已失效，请向分享者索取新链接。",
    "This preview is unavailable. Ask the sender for a new link.",
  );
  const slow = t(
    "请求过于频繁，请稍后重试。",
    "Too many requests. Please try again later.",
  );
  q("#label").textContent = t("只读预览", "Read-only review");
  pages.setAttribute("aria-label", t("选择页面", "Choose a page"));
  text.placeholder = t(
    "请描述这页需要调整的地方…",
    "What would you change on this page?",
  );
  send.textContent = t("提交意见", "Send feedback");
  function showNote(show) {
    form.hidden = !show;
    toggle.setAttribute("aria-expanded", String(show));
    toggle.textContent = show ? t("收起", "Close") : t("写意见", "Feedback");
    if (show) text.focus();
  }
  showNote(false);
  toggle.onclick = () => showNote(form.hidden);
  function stop(reason) {
    closed = true;
    clearInterval(timer);
    showNote(false);
    frame.hidden = pages.disabled = toggle.disabled = true;
    frame.removeAttribute("srcdoc");
    pages.replaceChildren();
    drafts.clear();
    text.value = "";
    q("#expires").textContent = "";
    state.hidden = false;
    state.textContent = reason;
    if (sheet) URL.revokeObjectURL(sheet);
  }
  async function request(path, body) {
    const res = await fetch("/review/" + path, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.status === 404) stop(unavailable);
      throw new Error(String(res.status));
    }
    return (await res.json()).data;
  }
  function count() {
    q("output").textContent = text.value.length + " / 800";
    send.disabled = busy || !text.value.trim();
  }
  text.oninput = () => {
    drafts.set(selected, { text: text.value, requestId: crypto.randomUUID() });
    message.textContent = "";
    count();
  };
  async function load(index, anchor) {
    if (closed || busy) return;
    busy = pages.disabled = toggle.disabled = frame.hidden = true;
    showNote(false);
    state.hidden = false;
    state.textContent = t("正在加载预览…", "Loading preview…");
    try {
      const page = await request("page?index=" + index);
      if (closed) return;
      selected = page.index;
      pages.replaceChildren(
        ...page.titles.map((title, i) => new Option(title, String(i))),
      );
      pages.value = String(selected);
      q("#expires").textContent =
        t("有效至 ", "Until ") +
        new Date(page.expiresAt).toLocaleString(zh ? "zh-CN" : "en", {
          dateStyle: "short",
          timeStyle: "short",
        });
      q("label").textContent =
        t("本页意见 · ", "Feedback · ") + page.titles[selected];
      text.value = drafts.get(selected)?.text ?? "";
      message.textContent = "";
      if (sheet) URL.revokeObjectURL(sheet);
      sheet = URL.createObjectURL(new Blob([page.css], { type: "text/css" }));
      frame.onload = () => {
        if (closed) return;
        const doc = frame.contentDocument;
        doc.addEventListener("click", (event) => {
          const link = event.target.closest("a[data-page]");
          if (!link) return;
          event.preventDefault();
          const target = Number(link.dataset.page);
          if (target !== selected) void load(target, link.dataset.anchor);
          else if (link.dataset.anchor)
            doc.getElementById(link.dataset.anchor)?.scrollIntoView();
          else frame.contentWindow.scrollTo(0, 0);
        });
        if (anchor) doc.getElementById(anchor)?.scrollIntoView();
      };
      frame.srcdoc = page.html.replace(
        "</head>",
        '<link rel="stylesheet" href="' + sheet + '"></head>',
      );
      frame.hidden = pages.disabled = toggle.disabled = busy = false;
      state.hidden = true;
      count();
    } catch (error) {
      if (!closed) stop(error.message === "429" ? slow : unavailable);
    }
  }
  pages.onchange = () => void load(Number(pages.value));
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (closed || busy || !text.value.trim()) return;
    const draft = drafts.get(selected);
    busy = pages.disabled = text.disabled = send.disabled = true;
    try {
      await request("comments", { index: selected, ...draft });
      drafts.delete(selected);
      text.value = "";
      message.textContent = t(
        "意见已提交给站点团队。",
        "Feedback sent to the site team.",
      );
    } catch (error) {
      message.textContent =
        error.message === "429"
          ? slow
          : error.message === "409"
            ? t("这条意见已提交。", "Already submitted.")
            : t("请检查文字后重试。", "Check your message and try again.");
    } finally {
      if (!closed) {
        busy = pages.disabled = text.disabled = false;
        count();
      }
    }
  };
  if (!/^[\w-]{43}$/.test(token)) return stop(unavailable);
  const check = () => {
    if (!closed && !document.hidden)
      void request("status").catch((error) => {
        // A rate limit is temporary. Keep drafts and use the next scheduled check.
        if (!closed && error.message !== "429") stop(unavailable);
      });
  };
  timer = setInterval(check, 30000);
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) check();
  });
  void load(0);
})();
