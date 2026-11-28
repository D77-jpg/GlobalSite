import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, X } from "lucide-react";
import { installFrameBehaviors } from "./frame-behaviors";
import { SuggestionEditor, type SuggestionContext } from "./CanvasActions";
import type { FrameCheckupItem } from "./checkup";
import { initialThemeClasses, paintTheme, type Theme } from "./themes";
import { trustedPreview } from "../trusted-preview";
import canvasStyle from "./frame.css?url";
import {
  canvasTarget,
  isTargetTheSame,
  storefrontPath,
  type CanvasTarget,
  type Draft,
  type PageRow,
} from "./draft";

export type CanvasAsset = {
  id: string;
  fileName: string;
  width?: number;
  height?: number;
};
export type Viewport = "desktop" | "mobile";
const fieldNames = {
  headline: ["首屏标题", "Hero headline"],
  summary: ["首屏摘要", "Hero summary"],
  primaryActionLabel: ["主按钮文案", "Primary action"],
  heading: ["区块标题", "Section heading"],
  body: ["区块正文", "Section copy"],
  pitch: ["产品卡卖点", "Product card pitch"],
};

function targetLabel(target: CanvasTarget, zh: boolean) {
  return target.kind === "image"
    ? zh
      ? "替换图片"
      : "Replace image"
    : fieldNames[target.field][zh ? 0 : 1];
}

function Editor({
  target,
  assets,
  zh,
  close,
  apply,
  suggestion,
  initialInstruction,
}: {
  target: CanvasTarget;
  assets: readonly CanvasAsset[];
  zh: boolean;
  close: () => void;
  apply: (data: string | { id: string; alt: string }) => void;
  suggestion?: SuggestionContext;
  initialInstruction?: string;
}) {
  const title = targetLabel(target, zh);
  const [text, setText] = useState(
    target.kind === "text" ? target.current : target.current.alt,
  );
  const [assetId, setAssetId] = useState(
    target.kind === "image" ? target.current.id : "",
  );
  const [showAi, setShowAi] = useState(Boolean(initialInstruction));
  const firstField = useRef<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null
  >(null);
  useLayoutEffect(() => {
    const input = firstField.current;
    const doc = input?.ownerDocument;
    const view = doc?.defaultView;
    if (!input || !doc || !view) return;
    input.focus({ preventScroll: true });
    // A native iframe event and the parent React commit can restore focus to the
    // trigger in the same frame. Retry only there or on the iframe body, never
    // after the user has interacted with another input or left the iframe.
    const check = view.requestAnimationFrame(() => {
      const focused = doc.activeElement;
      if (input.isConnected && (focused === doc.body || focused?.classList.contains("gs-canvas-anchor"))) {
        const host = view.frameElement;
        if (host && (host.ownerDocument.activeElement === host || host.ownerDocument.activeElement === host.ownerDocument.body))
          input.focus({ preventScroll: true });
      }
    });
    return () => view.cancelAnimationFrame(check);
  }, []);
  const submit = () => {
    if (target.kind === "text") {
      if (!target.required || text.trim()) apply(text.trim());
    } else if (
      assetId === target.current.id ||
      assets.some((a) => a.id === assetId)
    ) {
      apply({ id: assetId, alt: text.trim() });
    }
  };
  // The preview never gets allow-forms; even editor input uses parent-controlled buttons.
  return (
    <section
      className="gs-canvas-edit-popover"
      role="dialog"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        } else if (
          e.key === "Enter" &&
          (e.target as HTMLElement).tagName === "INPUT"
        ) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <header>
        <strong>{title}</strong>
        <button
          type="button"
          onClick={close}
          aria-label={zh ? "关闭编辑" : "Close edit"}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      {target.kind === "image" && (
        <label>
          {zh ? "资料库图片" : "Library image"}
          <select
            value={assetId}
            onChange={(event) => setAssetId(event.target.value)}
            ref={(el) => {
              firstField.current = el;
            }}
          >
            {!assets.some((a) => a.id === target.current.id) && (
              <option value={target.current.id}>
                {zh ? "现有图片" : "Current image"}
              </option>
            )}
            {assets.map((a) => (
              <option value={a.id} key={a.id}>
                {a.fileName}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {target.kind === "image"
          ? zh
            ? "图片说明"
            : "Image description"
          : zh
            ? "新文案"
            : "New text"}
        {target.kind === "text" && target.multiline ? (
          <textarea
            rows={4}
            maxLength={target.limit}
            value={text}
            onChange={(event) => setText(event.target.value)}
            ref={(el) => {
              firstField.current = el;
            }}
            required={target.required}
          />
        ) : (
          <input
            maxLength={target.kind === "text" ? target.limit : 200}
            value={text}
            onChange={(event) => setText(event.target.value)}
            ref={
              target.kind === "text"
                ? (el) => {
                    firstField.current = el;
                  }
                : undefined
            }
            required={target.kind === "text" && target.required}
          />
        )}
      </label>
      {target.kind === "text" && suggestion && (
        <div className="gs-canvas-ai-toggle">
          <button
            type="button"
            aria-expanded={showAi}
            onClick={() => setShowAi(!showAi)}
          >
            {zh ? "让 AI 建议" : "Ask AI"}
          </button>
          {showAi && (
            <SuggestionEditor
              context={suggestion}
              target={target.key}
              zh={zh}
              apply={apply}
              initialText={initialInstruction}
            />
          )}
        </div>
      )}
      <footer>
        <button
          className="gs-canvas-edit-apply"
          type="button"
          onClick={submit}
          disabled={target.kind === "text" && target.required && !text.trim()}
        >
          <Check size={15} aria-hidden="true" />
          {zh ? "应用到草稿" : "Apply to draft"}
        </button>
      </footer>
    </section>
  );
}

export function CanvasFrame({
  html,
  draft,
  baseDraft,
  pages,
  assets,
  viewport,
  canEdit,
  zh,
  onDraft,
  onNavigate,
  suggestion,
  command,
  theme,
  checks,
  onFix,
  onFind,
}: {
  html: string;
  draft: Draft;
  baseDraft: Draft;
  pages: readonly PageRow[];
  assets: readonly CanvasAsset[];
  viewport: Viewport;
  canEdit: boolean;
  zh: boolean;
  onDraft: (data: Draft) => void;
  onNavigate: (id: string) => void;
  suggestion?: SuggestionContext;
  command?: { text: string; key: string; nonce: number };
  theme?: Theme;
  checks?: readonly FrameCheckupItem[];
  onFix?: (check: FrameCheckupItem) => void;
  onFind?: (check: FrameCheckupItem) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [document, setDocument] = useState<Document | null>(null);
  const [selection, setSelection] = useState<{
    element: HTMLElement;
    key: string;
    instruction?: string;
    nonce?: number;
  } | null>(null);
  const [pin, setPin] = useState<string>();
  const previous = useRef<{ document: Document; draft: Draft }>();
  const baseTheme = useRef<{ document: Document; matches: string[] }>();
  useLayoutEffect(() => {
    if (!document) return;
    if (baseTheme.current?.document !== document)
      baseTheme.current = {
        document,
        matches: initialThemeClasses(document.body),
      };
    paintTheme(document, theme, baseTheme.current.matches);
  }, [document, theme]);
  const [srcDoc] = useState(() =>
    trustedPreview(html).replace(
      "</head>",
      `<link rel="stylesheet" href="${canvasStyle}"></head>`,
    ),
  );
  const state = useRef({ draft, pages, canEdit, zh, onNavigate });
  useLayoutEffect(() => {
    state.current = { draft, pages, canEdit, zh, onNavigate };
  }, [draft, pages, canEdit, zh, onNavigate]);

  useLayoutEffect(
    () => (document ? installFrameBehaviors(document, zh) : undefined),
    [document, zh],
  );

  useLayoutEffect(() => {
    if (!document) return;
    document.documentElement.classList.add("gs-canvas-preview");
    const editables = document.querySelectorAll<HTMLElement>(
      "[data-canvas-field]",
    );
    const decorated: Array<{
      element: HTMLElement;
      tabIndex: string | null;
      title: string | null;
    }> = [];
    for (const element of editables) {
      const key = element.dataset.canvasField ?? "";
      const target =
        canEdit && canvasTarget(key, state.current.draft, state.current.pages);
      if (!target) continue;
      decorated.push({
        element,
        tabIndex: element.getAttribute("tabindex"),
        title: element.getAttribute("title"),
      });
      element.classList.add("gs-canvas-editable");
      element.tabIndex = 0;
      // Keep headings and images semantic; the keyboard action is documented in the canvas chrome.
      element.title = (zh ? "编辑：" : "Edit: ") + targetLabel(target, zh);
    }
    const respond = (event: MouseEvent | KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const node = event.target as Element | null;
      if (
        !node ||
        node.nodeType !== 1 ||
        node.closest(".gs-canvas-edit-popover")
      )
        return;
      const isKey = event.type === "keydown";
      if (isKey && !["Enter", " "].includes((event as KeyboardEvent).key))
        return;
      if (!isKey && (event as MouseEvent).button !== 0) return;
      const element = node.closest<HTMLElement>(
        ".gs-canvas-editable[data-canvas-field]",
      );
      const key = element?.dataset.canvasField;
      const live = state.current;
      if (
        element &&
        key &&
        live.canEdit &&
        canvasTarget(key, live.draft, live.pages)
      ) {
        event.preventDefault();
        setSelection({ element, key });
        return;
      }
      if (isKey) return;
      setSelection(null);
      const link = node.closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      event.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (href.startsWith("#"))
        document
          .getElementById(href.slice(1))
          ?.scrollIntoView({ block: "start" });
      else if (
        href.startsWith("/") &&
        !href.startsWith("//") &&
        !link.hasAttribute("download")
      ) {
        const target = live.pages.find(
          (p) =>
            storefrontPath(p.path) === storefrontPath(href.split(/[?#]/, 1)[0]),
        );
        if (target) live.onNavigate(target.id);
      }
    };
    const blockLink = (event: Event) => {
      const element = event.target as Element | null;
      if (element?.nodeType === 1 && element.closest("a[href]"))
        event.preventDefault();
    };
    const blockSubmit = (event: Event) => event.preventDefault();
    document.addEventListener("click", respond, true);
    document.addEventListener("keydown", respond, true);
    document.addEventListener("auxclick", blockLink, true);
    document.addEventListener("contextmenu", blockLink, true);
    document.addEventListener("submit", blockSubmit, true);
    return () => {
      document.removeEventListener("click", respond, true);
      document.removeEventListener("keydown", respond, true);
      document.removeEventListener("auxclick", blockLink, true);
      document.removeEventListener("contextmenu", blockLink, true);
      document.removeEventListener("submit", blockSubmit, true);
      for (const { element, tabIndex, title } of decorated) {
        element.classList.remove("gs-canvas-editable");
        if (tabIndex === null) element.removeAttribute("tabindex");
        else element.setAttribute("tabindex", tabIndex);
        if (title === null) element.removeAttribute("title");
        else element.setAttribute("title", title);
      }
    };
  }, [document, canEdit, zh]);

  useLayoutEffect(() => {
    if (!document) return;
    const prior =
      previous.current?.document === document
        ? previous.current.draft
        : baseDraft;
    if (prior !== draft)
      for (const element of document.querySelectorAll<HTMLElement>(
        "[data-canvas-field]",
      )) {
        const key = element.dataset.canvasField ?? "";
        const target = canvasTarget(key, draft, pages);
        if (!target || isTargetTheSame(target, canvasTarget(key, prior, pages)))
          continue;
        if (target.kind === "text") {
          // Use text nodes only; model and user text never forms markup.
          if (target.field === "body" && target.current.includes("\n")) {
            element.replaceChildren(
              ...target.current
                .split("\n")
                .flatMap((line, i) =>
                  i
                    ? [
                        document.createElement("br"),
                        document.createTextNode(line),
                      ]
                    : [document.createTextNode(line)],
                ),
            );
          } else {
            element.textContent = target.current;
          }
        } else if (element.tagName === "IMG") {
          const img = element as HTMLImageElement;
          if (/^[a-f0-9]{24}$/.test(target.current.id))
            img.src = "/api/v1/assets/" + target.current.id;
          img.alt = target.current.alt;
          const asset = assets.find((a) => a.id === target.current.id);
          if (asset?.width && asset.height) {
            img.width = asset.width;
            img.height = asset.height;
          }
        }
      }
    previous.current = { document, draft };
  }, [document, draft, baseDraft, pages, assets]);

  useLayoutEffect(() => {
    if (!selection) return;
    selection.element.classList.add("gs-canvas-anchor");
    return () => selection.element.classList.remove("gs-canvas-anchor");
  }, [selection]);

  useLayoutEffect(() => {
    if (!document || !command || !canEdit) return;
    const element = Array.from(
      document.querySelectorAll<HTMLElement>("[data-canvas-field]"),
    ).find((node) => node.dataset.canvasField === command.key);
    if (
      !element ||
      !canvasTarget(command.key, state.current.draft, state.current.pages)
    )
      return;
    element.scrollIntoView({ block: "nearest" });
    setSelection({
      element,
      key: command.key,
      instruction: command.text,
      nonce: command.nonce,
    });
  }, [document, command, canEdit]);

  const active =
    canEdit && selection ? canvasTarget(selection.key, draft, pages) : null;
  const actionable = document
    ? (checks ?? []).flatMap((check) => {
        const anchor = check.blockKey
          ? document.getElementById(`block-${check.blockKey}`)
          : /^(HERO_|PRIMARY_ACTION)/.test(check.code)
            ? document.querySelector("main .hero")
            : null;
        return anchor ? [{ check, anchor }] : [];
      })
    : [];
  const close = () => {
    setSelection(null);
    const element = selection?.element;
    if (element) {
      const document = element.ownerDocument;
      // Give React time to remove the focused editor before restoring its trigger.
      document.defaultView?.requestAnimationFrame(() => {
        const focus = document.activeElement;
        if (element.isConnected && (!focus || focus === document.body || focus.closest(".gs-canvas-edit-popover"))) element.focus({ preventScroll: true });
      });
    }
  };
  return (
    <div className="decision-stage" data-viewport={viewport}>
      <iframe
        ref={frame}
        title={zh ? "网站画布" : "Website canvas"}
        sandbox="allow-same-origin"
        srcDoc={srcDoc}
        onLoad={() => {
          const element = frame.current;
          const next = element?.contentDocument;
          if (next?.URL === "about:srcdoc" && next.body) setDocument(next);
        }}
      />
      {actionable.map(({ check, anchor }) =>
        createPortal(
          <div className="gs-canvas-pin" data-severity={check.severity}>
            <button
              type="button"
              className="gs-canvas-pin-trigger"
              aria-label={check.message}
              aria-expanded={pin === check.id}
              onClick={() => {
                setPin(pin === check.id ? undefined : check.id);
                onFind?.(check);
              }}
            >
              !
            </button>
            {pin === check.id && (
              <div className="gs-canvas-pin-bubble">
                <p>{check.message}</p>
                {canEdit && check.action && (
                  <button type="button" onClick={() => onFix?.(check)}>
                    {zh ? "一键修复" : "Apply fix"}
                  </button>
                )}
              </div>
            )}
          </div>,
          anchor,
          check.id,
        ),
      )}
      {document &&
        active &&
        createPortal(
          <Editor
            key={
              active.key +
              (selection?.nonce === undefined ? "" : String(selection.nonce))
            }
            target={active}
            suggestion={suggestion}
            initialInstruction={selection?.instruction}
            assets={assets}
            zh={zh}
            close={close}
            apply={(value) => {
              if (active.kind === "text" && typeof value === "string")
                onDraft(active.change(draft, value));
              if (active.kind === "image" && typeof value !== "string")
                onDraft(active.change(draft, value));
              close();
            }}
          />,
          document.body,
        )}
    </div>
  );
}
