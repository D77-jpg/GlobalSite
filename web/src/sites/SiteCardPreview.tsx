import { useEffect, useRef, useState } from "react";
import { Globe2 } from "lucide-react";
import { api } from "../api";
import type { Locale } from "../i18n";
import { trustedPreview } from "../trusted-preview";

type PageSummary = { id: string; path: string; status: string };

/** Read-only draft previews, requested only when a card enters the viewport. */
export function SiteCardPreview({
  siteId,
  name,
  plannedPages,
  onPages,
  locale,
}: {
  siteId: string;
  name: string;
  plannedPages: number;
  onPages?: (siteId: string, pages: PageSummary[]) => void;
  locale: Locale;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [html, setHtml] = useState("");
  const [homePageId, setHomePageId] = useState<string | null>(null);
  const [creativeCssUrl, setCreativeCssUrl] = useState<string | null>(null);
  const [pages, setPages] = useState<PageSummary[]>();
  const [state, setState] = useState<"loading" | "ready" | "empty" | "failed">("loading");
  const zh = locale === "zh";

  useEffect(() => {
    if (!host.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "120px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setState("loading");
    setHtml("");
    setPages(undefined);
    async function load() {
      try {
        const result = await api<{ items: PageSummary[] }>(`/sites/${siteId}/pages`);
        if (!alive) return;
        setPages(result.items);
        onPages?.(siteId, result.items);
        const home = result.items.find((p) => p.path === "/") ?? result.items[0];
        if (!home) {
          setState("empty");
          return;
        }
        const preview = await api<{ html: string; creativeHash?: string | null }>(
          `/pages/${home.id}/preview`,
        );
        if (alive) {
          setHtml(preview.html);
          setHomePageId(home.id);
          setCreativeCssUrl(
            preview.creativeHash
              ? `/api/v1/pages/${home.id}/creative.css?v=${preview.creativeHash}`
              : null,
          );
          setState("ready");
        }
      } catch {
        if (alive) setState("failed");
      }
    }
    void load();
    return () => { alive = false; };
  }, [visible, siteId, onPages]);

  const approved = pages?.filter((p) => p.status === "approved").length ?? 0;
  const total = Math.max(plannedPages, pages?.length ?? 0);
  const status = state === "failed"
    ? (zh ? "预览暂时无法加载" : "Preview unavailable")
    : state === "empty"
      ? (zh ? "尚无网页草稿" : "No page drafts yet")
      : (zh ? "正在加载预览…" : "Loading preview…");
  const isBespoke = /<body\b[^>]*\bbespoke-site\b/.test(html);
  const interactiveScriptUrl =
    isBespoke && homePageId ? `/api/v1/pages/${homePageId}/interact.js` : null;
  return (
    <div ref={host} className="mac-site-preview-group">
      <div className="mac-site-card-preview">
        {state === "ready" && html ? (
          <iframe
            title={zh ? `${name} 当前草稿预览` : `${name} current draft preview`}
            sandbox={
              interactiveScriptUrl
                ? "allow-same-origin allow-scripts"
                : "allow-same-origin"
            }
            tabIndex={-1}
            loading="lazy"
            srcDoc={trustedPreview(html, {
              hideScrollbar: true,
              creativeCssUrl,
              interactiveScriptUrl,
            })}
          />
        ) : (
          <div className="mac-site-preview-empty" role="status">
            <Globe2 size={28} aria-hidden="true" />
            <span>{status}</span>
          </div>
        )}
      </div>
      {pages && (
        <div className="mac-site-approval">
          <div>
            <span>{zh ? "页面审批" : "Page approvals"}</span>
            <strong>{approved} / {total}</strong>
          </div>
          <progress max={Math.max(1, total)} value={approved} aria-label={zh ? "页面审批进度" : "Page approval progress"} />
        </div>
      )}
    </div>
  );
}
