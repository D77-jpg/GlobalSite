import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FileText,
  House,
  Layers3,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Smartphone,
  Tablet,
  Maximize2,
} from "lucide-react";
import { api } from "./api";
import type { Locale } from "./i18n";
import { orderedNodes } from "./site-plan";
import { SiteCopilot } from "./site-copilot";
import { trustedPreview } from "./trusted-preview";
import type { Row } from "./sites/shared";

export function SiteCanvasWorkspace({
  site,
  pages,
  runs,
  locale,
  canEdit,
  busy,
  onQueue,
  onNavigateTab,
}: {
  site: Row;
  pages?: Row[];
  runs?: Row[];
  locale: Locale;
  canEdit: boolean;
  busy: boolean;
  onQueue: (step: string, instructions?: string) => Promise<void>;
  onNavigateTab: (tab: string) => void;
}) {
  const zh = locale === "zh";
  const nodes = orderedNodes(site.plan?.nodes ?? []);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [device, setDevice] = useState<"desktop" | "tablet" | "mobile">(() =>
    window.matchMedia("(max-width: 600px)").matches ? "mobile" : "desktop",
  );
  const [area, setArea] = useState<"pages" | "canvas" | "agent">("canvas");
  const [hidePages, setHidePages] = useState(false);
  const [hideAgent, setHideAgent] = useState(false);
  const selected = nodes.find((node) => node.key === selectedKey) ?? nodes[0];
  const page = (pages ?? []).find((item) => item.nodeKey === selected?.key);
  const [preview, setPreview] = useState<{
    key: string;
    html: string;
    state: "loading" | "ready" | "failed";
  }>({ key: "", html: "", state: "loading" });
  const previewKey = page ? `${page.id}:${page.revision}` : "";
  useEffect(() => {
    if (!page?.id) return;
    let alive = true;
    const key = `${page.id}:${page.revision}`;
    setPreview({ key, html: "", state: "loading" });
    api<{ html: string }>(`/pages/${page.id}/preview`)
      .then((result) => {
        if (alive)
          setPreview({
            key,
            html: result.html ?? "",
            state: result.html ? "ready" : "failed",
          });
      })
      .catch(() => {
        if (alive) setPreview({ key, html: "", state: "failed" });
      });
    return () => {
      alive = false;
    };
  }, [page?.id, page?.revision]);
  const ready =
    preview.key === previewKey &&
    preview.state === "ready" &&
    Boolean(preview.html);
  const status = !page
    ? zh
      ? "待生成"
      : "Planned"
    : page.status === "approved"
      ? zh
        ? "已批准"
        : "Approved"
      : page.status === "blocked"
        ? zh
          ? "待补资料"
          : "Needs facts"
        : zh
          ? "草稿"
          : "Draft";

  return (
    <section
      className="site-canvas-workspace"
      data-area={area}
      data-hide-pages={hidePages}
      data-hide-agent={hideAgent}
      aria-label={zh ? "站点画布工作台" : "Site canvas workspace"}
    >
      <nav
        className="site-canvas-areas"
        aria-label={zh ? "工作区域" : "Workspace area"}
      >
        {(
          [
            ["pages", zh ? "页面" : "Pages"],
            ["canvas", zh ? "画布" : "Canvas"],
            ["agent", "Agent"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={area === key}
            onClick={() => setArea(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      <aside
        className="site-canvas-pages"
        aria-label={zh ? "网站页面" : "Site pages"}
      >
        <div className="site-canvas-panel-heading">
          <h2>{zh ? "页面" : "Pages"}</h2>
          <span>{nodes.length}</span>
        </div>
        <nav
          className="site-canvas-page-list"
          aria-label={zh ? "选择预览页面" : "Select preview page"}
        >
          {nodes.map((node) => {
            const draft = (pages ?? []).find(
              (item) => item.nodeKey === node.key,
            );
            const Icon = node.path === "/" ? House : FileText;
            return (
              <button
                type="button"
                key={node.key}
                aria-pressed={selected?.key === node.key}
                onClick={() => {
                  setSelectedKey(node.key);
                  setArea("canvas");
                }}
              >
                <Icon size={15} aria-hidden="true" />
                <span>
                  {node.title}
                  <small>{node.path}</small>
                </span>
                <i
                  className={
                    "site-canvas-page-dot is-" + (draft?.status ?? "planned")
                  }
                  aria-hidden="true"
                />
              </button>
            );
          })}
          {!nodes.length && (
            <p className="site-canvas-empty-copy">
              {zh
                ? "规划并确认结构后，页面将显示在这里。"
                : "Pages appear here after planning the site structure."}
            </p>
          )}
        </nav>
        {page && (
          <div className="site-canvas-blocks">
            <h3>
              {zh ? "当前页区块" : "Page sections"}
              <span>{page.blocks?.length ?? 0}</span>
            </h3>
            {(page.blocks ?? []).map((block: Row, index: number) => (
              <div key={block.key ?? index}>
                <Layers3 size={13} aria-hidden="true" />
                <span>{block.heading || block.type}</span>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          className="site-canvas-structure-link"
          onClick={() => onNavigateTab("planning")}
        >
          {zh ? "编辑网站结构" : "Edit site structure"}
        </button>
      </aside>
      <div className="site-canvas-main">
        <div className="site-canvas-toolbar">
          <div>
            <strong>{selected?.title ?? site.name}</strong>
            <span>{status}</span>
          </div>
          <div className="site-canvas-view-actions">
            <button
              type="button"
              className="site-canvas-panel-toggle"
              aria-label={
                hidePages
                  ? zh
                    ? "展开页面栏"
                    : "Expand pages"
                  : zh
                    ? "收起页面栏"
                    : "Collapse pages"
              }
              aria-pressed={hidePages}
              onClick={() => setHidePages(!hidePages)}
            >
              {hidePages ? (
                <PanelLeftOpen size={16} />
              ) : (
                <PanelLeftClose size={16} />
              )}
            </button>
            <button
              type="button"
              className="site-canvas-panel-toggle"
              aria-label={
                hideAgent
                  ? zh
                    ? "展开 Agent"
                    : "Expand Agent"
                  : zh
                    ? "收起 Agent"
                    : "Collapse Agent"
              }
              aria-pressed={hideAgent}
              onClick={() => setHideAgent(!hideAgent)}
            >
              {hideAgent ? (
                <PanelRightOpen size={16} />
              ) : (
                <PanelRightClose size={16} />
              )}
            </button>
            {page && (
              <Link to={"/pages/" + page.id}>
                {zh ? "进入精修" : "Edit page"}
                <Maximize2 size={13} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
        <div className="site-canvas-preview-area">
          <div className={"site-canvas-preview is-" + device}>
            <div className="site-canvas-frame-label">
              <span>
                {device === "desktop"
                  ? zh
                    ? "桌面"
                    : "Desktop"
                  : device === "tablet"
                    ? zh
                      ? "平板"
                      : "Tablet"
                    : zh
                      ? "手机"
                      : "Mobile"}
              </span>
              <span>{selected?.path ?? "/"}</span>
            </div>
            <div className={"site-canvas-frame-viewport is-" + device}>
              {ready ? (
                <iframe
                  key={page?.id}
                  title={zh ? "当前页面预览" : "Current page preview"}
                  sandbox="allow-same-origin"
                  srcDoc={trustedPreview(preview.html)}
                />
              ) : (
                <div className="site-canvas-preview-empty" role="status">
                  <Monitor size={28} aria-hidden="true" />
                  <h3>
                    {!nodes.length
                      ? zh
                        ? "从网站结构开始"
                        : "Start with site structure"
                      : !page
                        ? zh
                          ? "该页面尚未生成"
                          : "This page has no draft yet"
                        : preview.key === previewKey &&
                            preview.state === "failed"
                          ? zh
                            ? "暂时无法加载预览"
                            : "Preview could not be loaded"
                          : zh
                            ? "正在加载页面…"
                            : "Loading page…"}
                  </h3>
                  <p>
                    {!page
                      ? zh
                        ? "完成规划或生成草稿后，在这里查看真实网站页面。"
                        : "Plan the site or generate a draft to preview the actual page here."
                      : zh
                        ? "预览只读取当前草稿，不改变页面状态。"
                        : "The preview reads the current draft without changing its status."}
                  </p>
                  {!page && (
                    <button
                      type="button"
                      className="gs-btn"
                      onClick={() =>
                        onNavigateTab(nodes.length ? "pages" : "planning")
                      }
                    >
                      {nodes.length
                        ? zh
                          ? "查看页面内容"
                          : "View page content"
                        : zh
                          ? "规划网站结构"
                          : "Plan site structure"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          <div
            className="site-canvas-devices"
            aria-label={zh ? "预览设备" : "Preview device"}
          >
            {(
              [
                ["desktop", Monitor, zh ? "桌面预览" : "Desktop preview"],
                ["tablet", Tablet, zh ? "平板预览" : "Tablet preview"],
                ["mobile", Smartphone, zh ? "手机预览" : "Mobile preview"],
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                aria-label={label}
                aria-pressed={device === key}
                onClick={() => setDevice(key)}
              >
                <Icon size={16} aria-hidden="true" />
              </button>
            ))}
            <span>{zh ? "适合画布" : "Fit canvas"}</span>
          </div>
        </div>
      </div>
      <div className="site-canvas-agent">
        <SiteCopilot
          site={site}
          pages={pages}
          runs={runs}
          locale={locale}
          canEdit={canEdit}
          busy={busy}
          onQueue={onQueue}
          onNavigateTab={onNavigateTab}
        />
      </div>
    </section>
  );
}
