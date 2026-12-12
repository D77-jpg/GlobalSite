import { useEffect, useState } from "react";
import { Copy, Link2, MessagesSquare, RefreshCw } from "lucide-react";
import { api } from "../api";

type LinkRow = { id: string; createdAt: string; expiresAt: string };
type Review = {
  id: string;
  pageId: string;
  pageTitle: string;
  versionNumber: number;
  createdAt: string;
  text: string;
};
const date = (time: string, zh: boolean) =>
  new Date(time).toLocaleString(zh ? "zh-CN" : "en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

function LinkManager({ versionId, zh }: { versionId: string; zh: boolean }) {
  const endpoint = "/site-versions/" + versionId + "/share-links";
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [fresh, setFresh] = useState<{ url: string; link: LinkRow } | null>(
    null,
  );
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState("");
  const failure = zh
    ? "操作失败，请重试。"
    : "Could not complete this action. Try again.";
  useEffect(() => {
    let current = true;
    void api<LinkRow[]>(endpoint)
      .then((rows) => {
        if (current) setLinks(rows);
      })
      .catch(() => {
        if (current) setNotice(failure);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [endpoint, failure]);
  async function change(id?: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (id) {
        await api("/share-links/" + id + "/revoke", "POST", {});
        setLinks((prev) => prev.filter((item) => item.id !== id));
        if (fresh?.link.id === id) setFresh(null);
        setNotice(zh ? "链接已撤销。" : "Link revoked.");
      } else {
        const result = await api<{ link: LinkRow; url: string }>(
          endpoint,
          "POST",
          { hours, requestId: crypto.randomUUID() },
        );
        setLinks((prev) => [result.link, ...prev]);
        setFresh(result);
      }
    } catch {
      setNotice(failure);
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      if (fresh) await navigator.clipboard.writeText(fresh.url);
      setNotice(zh ? "链接已复制。" : "Link copied.");
    } catch {
      setNotice(
        zh ? "请选中链接手动复制。" : "Select the link to copy it manually.",
      );
    }
  }
  return (
    <>
      <p>
        {zh
          ? "持有链接的人可预览此版本并留下意见。链接只显示一次，关闭前请复制。"
          : "Anyone with the link can preview this build and leave feedback. Copy it before closing."}
      </p>
      <div className="sn-share-row">
        <select
          aria-label={zh ? "有效期" : "Expires in"}
          value={hours}
          disabled={busy}
          onChange={(e) => setHours(Number(e.target.value))}
        >
          {[
            [1, "1 小时", "1 hour"],
            [24, "1 天", "1 day"],
            [72, "3 天", "3 days"],
            [168, "7 天", "7 days"],
          ].map(([value, cn, en]) => (
            <option key={value} value={value}>
              {zh ? cn : en}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="sn-btn is-sm is-primary"
          disabled={busy}
          onClick={() => void change()}
        >
          {zh ? "生成链接" : "Create link"}
        </button>
      </div>
      {fresh && (
        <div className="sn-share-row">
          <input
            aria-label={zh ? "分享链接" : "Review link"}
            value={fresh.url}
            readOnly
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            className="sn-btn is-sm"
            onClick={() => void copy()}
          >
            <Copy size={14} />
            {zh ? "复制链接" : "Copy link"}
          </button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {links.map((row) => (
        <div key={row.id} className="sn-share-row sn-share-item">
          <span>
            {zh ? "到期时间 " : "Expires "}
            {date(row.expiresAt, zh)} · {row.id.slice(-6)}
          </span>
          <button
            type="button"
            className="sn-btn is-sm"
            disabled={busy}
            onClick={() => void change(row.id)}
          >
            {zh ? "撤销" : "Revoke"}
          </button>
        </div>
      ))}
    </>
  );
}

export function SharePreview({
  versions,
  zh,
}: {
  versions: { id: string; number: number }[];
  zh: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("");
  const version = versions.find((row) => row.id === selected) ?? versions[0];
  if (!version) return null;
  return (
    <section className="sn-review">
      <button
        type="button"
        className="sn-btn is-sm"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Link2 size={14} />
        {zh ? "分享预览" : "Share preview"}
      </button>
      {open && (
        <div className="sn-share-panel">
          <label className="sn-share-row">
            {zh ? "只读版本" : "Read-only build"}
            <select
              value={version.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {versions.map((row) => (
                <option key={row.id} value={row.id}>
                  v{row.number}
                </option>
              ))}
            </select>
          </label>
          <LinkManager key={version.id} versionId={version.id} zh={zh} />
        </div>
      )}
    </section>
  );
}

export function ReviewInbox({
  siteId,
  zh,
  pages,
  disabled,
  onUse,
}: {
  siteId: string;
  zh: boolean;
  pages: { id: string }[];
  disabled: boolean;
  onUse: (row: Review) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Review[]>([]);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function load(before?: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const batch = await api<Review[]>(
        "/sites/" +
          siteId +
          "/share-comments" +
          (before ? "?before=" + before : ""),
      );
      setRows((prev) => (before ? [...prev, ...batch] : batch));
      setMore(batch.length === 30);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="sn-review">
      <div className="sn-share-row">
        <button
          type="button"
          className="sn-btn is-sm"
          aria-expanded={open}
          onClick={() => {
            if (!open) void load();
            setOpen(!open);
          }}
        >
          <MessagesSquare size={14} />
          {zh ? "评审意见" : "Reviewer feedback"}
        </button>
        {open && (
          <button
            className="sn-btn is-sm"
            type="button"
            disabled={busy}
            aria-label={zh ? "刷新意见" : "Refresh feedback"}
            onClick={() => void load()}
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>
      {open && (
        <div className="sn-feedback-list">
          {failed && (
            <p role="alert">
              {zh
                ? "意见加载失败，请刷新。"
                : "Could not load feedback. Try refreshing."}
            </p>
          )}
          {busy && <p role="status">{zh ? "加载中…" : "Loading…"}</p>}
          {!failed && !busy && !rows.length && (
            <p>{zh ? "还没有收到评审意见。" : "No feedback yet."}</p>
          )}
          {rows.map((row) => {
            const available = pages.some((page) => page.id === row.pageId);
            return (
              <article key={row.id}>
                <strong>{row.pageTitle}</strong>
                <small>
                  v{row.versionNumber} · {date(row.createdAt, zh)}
                </small>
                <p>{row.text}</p>
                <button
                  type="button"
                  className="sn-btn is-sm"
                  disabled={!available || disabled}
                  onClick={() => {
                    if (onUse(row)) setOpen(false);
                  }}
                >
                  {available
                    ? zh
                      ? "转为精修指令"
                      : "Use as refinement"
                    : zh
                      ? "原页面已移除"
                      : "Page removed"}
                </button>
              </article>
            );
          })}
          {more && (
            <button
              type="button"
              className="sn-btn is-sm"
              disabled={busy}
              onClick={() => void load(rows.at(-1)?.id)}
            >
              {zh ? "加载更多" : "Load more"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
