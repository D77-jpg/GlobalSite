import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpenCheck,
  Boxes,
  Check,
  ChevronDown,
  ClipboardCheck,
  FileStack,
  FileText,
  Globe2,
  Inbox,
  Layers3,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  Monitor,
  Network,
  Palette,
  Rocket,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Smartphone,
  X,
} from "lucide-react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, ApiError } from "../api";
import { rememberPage } from "../current-site";
import { errors, type Locale } from "../i18n";
import { siteMessages } from "../sites-i18n";
import { CanvasFrame, type CanvasAsset, type Viewport } from "./CanvasFrame";
import { ActionCapsule } from "./CanvasActions";
import { checkupLabel, type Checkup, type FrameCheckupItem } from "./checkup";
import { OpeningScene } from "./OpeningScene";
import { isTheme, themeChoices, type Theme } from "./themes";
import {
  pageDraft,
  sameDraft,
  type CanvasIssue,
  type Draft,
  type PageRow,
} from "./draft";

type Role = "admin" | "editor" | "viewer";
type Site = {
  id: string;
  name: string;
  demoMode?: boolean;
  demoOnly?: true;
  storefrontTheme?: Theme;
  storefrontRecipe?: "coffee-home-v1";
  language?: string;
  status: string;
  revision: number;
  productIds?: string[];
};
type LoadedPage = {
  page: PageRow;
  html: string;
  key: number;
  initialDraft: Draft;
};
type SitePages = { items: PageRow[] };
type Preview = { html: string; hash: string; issues: CanvasIssue[] };

function fallbackError(error: unknown, zh: boolean) {
  const code = error instanceof ApiError ? error.code : "";
  if (code === "DEMO_ONLY")
    return zh
      ? "此内容仅用于私有演示，不能确认或发布。"
      : "This private demonstration cannot be approved or published.";
  if (code === "STOREFRONT_RECIPE_LANGUAGE")
    return zh
      ? "商用咖啡设备配方目前仅支持英文站。"
      : "The coffee equipment recipe currently supports English sites only.";
  return (
    errors[code]?.[zh ? 0 : 1] ??
    (zh ? "操作未完成，请重试。" : "This action didn’t finish. Try again.")
  );
}
function getPageLabel(page: PageRow) {
  return page.presentation?.navigationLabel || page.title;
}

export function DecisionCanvas({
  locale,
  role,
}: {
  locale: Locale;
  role: Role;
}) {
  const { id } = useParams();
  return (
    <CanvasWorkspace key={id} id={id ?? ""} zh={locale === "zh"} role={role} />
  );
}

function CanvasWorkspace({
  id,
  zh,
  role,
}: {
  id: string;
  zh: boolean;
  role: Role;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useSearchParams();
  const [site, setSite] = useState<Site>();
  const [pages, setPages] = useState<PageRow[]>();
  const [assets, setAssets] = useState<CanvasAsset[]>([]);
  const [workspaceError, setWorkspaceError] = useState<unknown>();
  const [loaded, setLoaded] = useState<LoadedPage>();
  const [draft, setDraft] = useState<Draft>();
  const [patching, setPatching] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<unknown>();
  const [draftCheck, setDraftCheck] = useState<{
    draft: Draft;
    pageId: string;
    result: Checkup;
  }>();
  const [reload, setReload] = useState(0);
  const [viewport, setViewport] = useState<Viewport>("desktop");
  const [showCheck, setShowCheck] = useState(false);
  const [checkup, setCheckup] = useState<{ pageId: string; data: Checkup }>();
  const [checkupError, setCheckupError] = useState(false);
  const [checkSeq, setCheckSeq] = useState(0);
  const [activeReview, setActiveReview] = useState<{
    id: string;
    pageId: string;
    status: string;
  }>();
  const [consent, setConsent] = useState(false);
  const [theme, setTheme] = useState<Theme>();
  const [recipe, setRecipe] = useState<"coffee-home-v1" | null>();
  const [themeMenu, setThemeMenu] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [command, setCommand] = useState<{
    text: string;
    key: string;
    nonce: number;
  }>();
  const [commandMessage, setCommandMessage] = useState("");
  const commandSeq = useRef(0);
  const [history, setHistory] = useState<Draft[]>([]);
  const [drawer, setDrawer] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);
  const frameSequence = useRef(0);
  const saveLease = useRef(false);
  const selection = query.get("page");
  const pageId =
    pages?.find((p) => p.id === selection)?.id ??
    pages?.find((p) => p.type === "home")?.id ??
    pages?.[0]?.id;
  const page = loaded?.page.id === pageId ? loaded : undefined;
  const canEdit = role !== "viewer" && site?.status !== "archived";
  const dirty = Boolean(
    draft && page && !sameDraft(draft, pageDraft(page.page)),
  );
  const conflict =
    problem instanceof ApiError &&
    ["REVISION_CONFLICT", "SOURCE_CHANGED"].includes(problem.code);
  const active = useRef({ id: pageId, key: page?.key });
  active.current = { id: pageId, key: page?.key };

  useEffect(() => {
    let live = true;
    void Promise.all([
      api<Site>("/sites/" + id),
      api<SitePages>("/sites/" + id + "/pages"),
    ])
      .then(([s, p]) => {
        if (!live) return;
        setSite(s);
        setPages(p.items);
      })
      .catch((error: unknown) => {
        if (live) setWorkspaceError(error);
      });
    if (role !== "viewer") {
      void api<{ items: CanvasAsset[] }>("/assets?kind=image&limit=100")
        .then((result) => {
          if (live) setAssets(result.items);
        })
        .catch(() => {
          /* Existing image descriptions remain editable if the library is unavailable. */
        });
    }
    return () => {
      live = false;
    };
  }, [id, role]);

  // S39a: after an intake channel succeeds, refresh the real counters the
  // opening ribbon derives from (products, assets). Never fabricates state.
  const refreshWorkspace = () => {
    void api<Site>("/sites/" + id)
      .then(setSite)
      .catch(() => undefined);
    if (role !== "viewer") {
      void api<{ items: CanvasAsset[] }>("/assets?kind=image&limit=100")
        .then((result) => setAssets(result.items))
        .catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!pageId) return;
    let live = true;
    const frameKey = ++frameSequence.current;
    setLoaded(undefined);
    setDraft(undefined);
    setHistory([]);
    setCommand(undefined);
    setConsent(false);
    setSaved(false);
    setProblem(undefined);
    const load = async () => {
      for (let attempt = 0; attempt < 2 && live; attempt++) {
        const [current, preview] = await Promise.all([
          api<PageRow>("/pages/" + pageId),
          api<Preview>("/pages/" + pageId + "/canvas-preview"),
        ]);
        if (!live) return;
        if (current.siteId !== id) throw new ApiError("NOT_FOUND", 404);
        if (current.hash !== preview.hash) continue;
        const initialDraft = pageDraft(current);
        setLoaded({
          page: { ...current, issues: preview.issues },
          html: preview.html,
          key: frameKey,
          initialDraft,
        });
        setDraft(initialDraft);
        rememberPage(id, pageId);
        return;
      }
      if (live) throw new ApiError("REVISION_CONFLICT", 409);
    };
    void load().catch((error: unknown) => {
      if (live) setProblem(error);
    });
    return () => {
      live = false;
    };
  }, [id, pageId, reload]);

  const pageRevision = page?.page.revision;
  const siteRevision = site?.revision;
  const effectiveTheme =
    theme ??
    site?.storefrontTheme ??
    (site?.storefrontRecipe ? "precision-industrial" : undefined);
  const themePending =
    Boolean(theme && theme !== site?.storefrontTheme) ||
    (recipe !== undefined && recipe !== (site?.storefrontRecipe ?? null));
  useEffect(() => {
    if (!showCheck || !pageId || !pageRevision || !siteRevision || dirty)
      return;
    let live = true;
    setCheckupError(false);
    void api<Checkup>(`/pages/${pageId}/canvas-checkup`)
      .then((result) => {
        if (
          live &&
          result.pageRevision === pageRevision &&
          result.siteRevision === siteRevision
        )
          setCheckup({ pageId, data: result });
        else if (live) setCheckupError(true);
      })
      .catch(() => {
        if (live) setCheckupError(true);
      });
    return () => {
      live = false;
    };
  }, [showCheck, pageId, pageRevision, siteRevision, dirty, checkSeq]);
  useEffect(() => {
    if (!activeReview || !["queued", "running"].includes(activeReview.status))
      return;
    let live = true;
    const timer = setTimeout(() => {
      void api<{ status: string }>(`/agent-runs/${activeReview.id}`)
        .then((value) => {
          if (live) {
            setActiveReview({ ...activeReview, status: value.status });
            if (value.status === "succeeded") setCheckSeq((n) => n + 1);
          }
        })
        .catch(() => {
          if (live) setActiveReview({ ...activeReview, status: "failed" });
        });
    }, 2000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [activeReview]);

  useEffect(() => {
    if (
      !canEdit ||
      !draft ||
      !pageId ||
      pageRevision === undefined ||
      siteRevision === undefined ||
      !dirty ||
      !showCheck ||
      themePending
    )
      return;
    let live = true;
    const timer = setTimeout(() => {
      if (!live) return;
      setCheckupError(false);
      void api<Checkup>(`/pages/${pageId}/canvas-checkup`, "POST", {
        pageRevision,
        siteRevision,
        data: draft,
      })
        .then((result) => {
          if (
            live &&
            result.siteRevision === siteRevision &&
            result.pageRevision === pageRevision &&
            result.matchedReport === null
          )
            setDraftCheck({ draft, pageId, result });
        })
        .catch(() => {
          if (live) setCheckupError(true);
        });
    }, 280);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [
    pageId,
    pageRevision,
    siteRevision,
    dirty,
    draft,
    canEdit,
    showCheck,
    themePending,
  ]);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawer && !dialog.open) dialog.showModal();
    if (!drawer && dialog.open) dialog.close();
  }, [drawer]);

  useEffect(() => {
    if (!dirty && !patching) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, patching]);

  function mayExit() {
    if (saveLease.current) return false;
    return (
      !dirty ||
      window.confirm(
        zh
          ? "此页有未保存的更改。放弃这些更改吗？"
          : "Discard unsaved changes on this page?",
      )
    );
  }
  function visit(path: string) {
    if (mayExit()) navigate(path);
  }
  function selectPage(next: string) {
    if (next === pageId || !pages?.some((p) => p.id === next) || !mayExit())
      return;
    setQuery({ page: next });
  }
  function change(next: Draft) {
    if (!draft || sameDraft(draft, next) || saveLease.current) return;
    setHistory((entries) => [...entries.slice(-29), draft]);
    setDraft(next);
    setSaved(false);
  }
  function undo() {
    const latest = history.at(-1);
    if (!latest || saveLease.current) return;
    setHistory((entries) => entries.slice(0, -1));
    setDraft(latest);
    setSaved(false);
  }
  async function save() {
    if (!canEdit || !dirty || !draft || !page || saveLease.current) return;
    saveLease.current = true;
    setPatching(true);
    setProblem(undefined);
    try {
      const current = await api<PageRow>("/pages/" + page.page.id, "PATCH", {
        revision: page.page.revision,
        data: draft,
      });
      if (active.current.id !== current.id || active.current.key !== page.key)
        return;
      setLoaded({ ...page, page: current });
      setPages((items) =>
        items?.map((item) => (item.id === current.id ? current : item)),
      );
      setDraft(pageDraft(current));
      setSaved(true);
    } catch (error) {
      if (active.current.id === page.page.id && active.current.key === page.key)
        setProblem(error);
    } finally {
      saveLease.current = false;
      setPatching(false);
    }
  }

  async function applyTheme() {
    if (
      !themePending ||
      !site ||
      dirty ||
      saveLease.current ||
      role !== "admin"
    )
      return;
    const nextTheme = effectiveTheme ?? "precision-industrial";
    const recipeChanged =
      recipe !== undefined && recipe !== (site.storefrontRecipe ?? null);
    saveLease.current = true;
    setThemeSaving(true);
    setProblem(undefined);
    try {
      const next = await api<Site>(`/sites/${id}/storefront`, "PATCH", {
        revision: site.revision,
        theme: nextTheme,
        ...(recipe !== undefined ? { recipe } : {}),
      });
      setSite(next);
      setRecipe(undefined);
      const nextPages = await api<SitePages>(`/sites/${id}/pages`);
      setPages(nextPages.items);
      const structuralThemeChange =
        nextTheme === "flagship-editorial" ||
        site.storefrontTheme === "flagship-editorial";
      // Sync the new revision without reloading the current iframe or losing its scroll.
      const latest = nextPages.items.find((item) => item.id === page?.page.id);
      // If another writer also changed content, do not pair the saved revision with stale DOM.
      if (
        !recipeChanged &&
        !structuralThemeChange &&
        latest &&
        page &&
        draft &&
        sameDraft(draft, pageDraft(latest))
      ) {
        setLoaded({ ...page, page: latest });
        setDraft(pageDraft(latest));
        setHistory([]);
      } else setReload((n) => n + 1);
      setThemeMenu(false);
      setCheckSeq((n) => n + 1);
    } catch (error) {
      setProblem(error);
    } finally {
      setThemeSaving(false);
      saveLease.current = false;
    }
  }

  function handleCommand(text: string) {
    setCommandMessage("");
    if (
      /^(?:打开|开始|查看)?\s*(?:买家体检|buyer checkup|review)\s*[。！!]?$/i.test(
        text,
      ) ||
      /^(?:open |show )buyer checkup$/i.test(text)
    ) {
      setShowCheck(true);
      return;
    }
    const style = /旗舰|瑞士|flagship|swiss/i.test(text)
      ? "flagship-editorial"
      : /工业|industrial/i.test(text)
        ? "precision-industrial"
        : /批发|wholesale/i.test(text)
          ? "wholesale-catalog"
          : /精品|编辑风|editorial/i.test(text)
            ? "editorial-brand"
            : null;
    if (style && /换|主题|风格|theme|style/i.test(text)) {
      setTheme(style);
      setThemeMenu(true);
      return;
    }
    const key = /摘要|副标题|summary/i.test(text)
      ? "summary"
      : /按钮|CTA|action/i.test(text)
        ? "primaryActionLabel"
        : "headline";
    if (!draft?.presentation) {
      setCommandMessage(
        zh
          ? "这页暂无可改写的首屏文案，请先在画布点选一个可编辑区域。"
          : "This page has no editable hero. Choose an editable section on the canvas.",
      );
      return;
    }
    setCommand({ text, key, nonce: ++commandSeq.current });
  }

  async function queueReview() {
    if (
      !site ||
      !page ||
      !consent ||
      !canEdit ||
      dirty ||
      themePending ||
      patching
    )
      return;
    setProblem(undefined);
    setConsent(false);
    try {
      const job = await api<{ id: string; status: string }>(
        `/sites/${id}/agent-runs`,
        "POST",
        { step: "review", pageKey: page.page.nodeKey, consent: true },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      setActiveReview({ ...job, pageId: page.page.id });
    } catch (error) {
      setProblem(error);
    }
  }

  const status = problem || workspaceError;
  const copy = (cn: string, en: string) => (zh ? cn : en);
  const savedCheckup =
    checkup?.pageId === pageId &&
    checkup?.data.pageRevision === pageRevision &&
    checkup?.data.siteRevision === siteRevision
      ? checkup?.data
      : undefined;
  const activeCheckup =
    !dirty && !themePending && !checkupError ? savedCheckup : undefined;
  // The same saved revision may have several local draft generations. Match identity as well as revisions.
  const pendingDraftCheckup =
    dirty &&
    !themePending &&
    !checkupError &&
    draftCheck?.draft === draft &&
    draftCheck?.pageId === pageId &&
    draftCheck?.result.pageRevision === pageRevision &&
    draftCheck?.result.siteRevision === siteRevision
      ? draftCheck?.result
      : undefined;
  const currentCheckup = activeCheckup ?? pendingDraftCheckup;
  const labelIssue = (code: string) =>
    checkupLabel(code, zh) ??
    (siteMessages[code as keyof typeof siteMessages] ?? errors[code])?.[
      zh ? 0 : 1
    ] ??
    copy(
      "请在页面审核中查看这项问题。",
      "Review this issue in the page editor.",
    );
  const frameChecks: FrameCheckupItem[] = !showCheck
    ? []
    : currentCheckup
      ? [
          ...currentCheckup.checks.map((item) => ({
            ...item,
            message: labelIssue(item.code),
          })),
          ...(activeCheckup?.matchedReport?.findings ?? []).map((item, i) => ({
            ...item,
            id: `review-${i}`,
            message: item.recommendation,
          })),
        ]
      : (dirty || themePending ? [] : (page?.page.issues ?? [])).map(
          (item, i) => ({
            ...item,
            id: `draft-${i}`,
            severity: "error",
            message: labelIssue(item.code),
          }),
        );
  const review = activeReview?.pageId === pageId ? activeReview : undefined;

  function applyCheck(check: FrameCheckupItem) {
    if (
      !activeCheckup ||
      !draft ||
      !canEdit ||
      !check.blockKey ||
      !check.action
    )
      return;
    const target = draft.blocks.find((block) => block.key === check.blockKey);
    if (!target) return;
    if (
      check.action === "simplify-cta" &&
      target === draft.blocks.at(-1) &&
      target.type === "cta"
    )
      change({
        ...draft,
        blocks: draft.blocks.filter((block) => block !== target),
      });
    if (
      check.action === "complete-alt" &&
      target.type === "image" &&
      target.assetId &&
      !target.alt.trim() &&
      target.body.trim()
    )
      change({
        ...draft,
        blocks: draft.blocks.map((block) =>
          block === target ? { ...block, alt: block.body.trim() } : block,
        ),
      });
  }
  return (
    <main
      className="decision-canvas"
      data-demo={site?.demoOnly || site?.demoMode || undefined}
      aria-label={copy("全屏拍板画布", "Decision canvas")}
    >
      <header className="decision-toolbar">
        <div className="decision-toolbar-start">
          <button
            className="decision-icon"
            type="button"
            aria-label={copy("打开菜单", "Open menu")}
            onClick={() => setDrawer(true)}
          >
            <Menu size={19} aria-hidden="true" />
          </button>
          {site && (
            <span className="decision-site-name" title={site.name}>
              {site.name}
            </span>
          )}
          <label className="decision-switcher">
            <span className="decision-sr">
              {copy("页面切换", "Switch page")}
            </span>
            <select
              value={pageId ?? ""}
              disabled={!pages?.length || patching}
              onChange={(e) => selectPage(e.target.value)}
            >
              {!pages?.length && (
                <option value="">{copy("选择页面", "Choose page")}</option>
              )}
              {pages?.map((item) => (
                <option key={item.id} value={item.id}>
                  {getPageLabel(item)}
                </option>
              ))}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>
        </div>
        <div className="decision-toolbar-center">
          <button
            type="button"
            aria-pressed={showCheck}
            disabled={!page}
            aria-label={copy("买家体检", "Buyer checkup")}
            onClick={() => setShowCheck(!showCheck)}
          >
            <ClipboardCheck size={16} aria-hidden="true" />
            <span>{copy("买家体检", "Buyer checkup")}</span>
          </button>
          {page && (
            <button
              type="button"
              aria-label={copy("风格切换", "Switch style")}
              aria-expanded={themeMenu}
              onClick={() => setThemeMenu(!themeMenu)}
            >
              <Palette size={16} aria-hidden="true" />
              <span>
                {themeChoices.find((choice) => choice.key === effectiveTheme)?.[
                  zh ? "zh" : "en"
                ] ?? copy("换风格", "Style")}
              </span>
            </button>
          )}
          {showCheck && currentCheckup?.readiness != null && (
            <span
              className="decision-score"
              title={copy(
                "买家就绪度，不是转化率",
                "Buyer readiness, not conversion rate",
              )}
            >
              {currentCheckup.readiness}/100
            </span>
          )}
          <button
            type="button"
            className="decision-icon"
            aria-label={
              viewport === "desktop"
                ? copy("手机预览", "Mobile preview")
                : copy("桌面预览", "Desktop preview")
            }
            onClick={() =>
              setViewport(viewport === "desktop" ? "mobile" : "desktop")
            }
          >
            {viewport === "desktop" ? (
              <Smartphone size={17} aria-hidden="true" />
            ) : (
              <Monitor size={17} aria-hidden="true" />
            )}
          </button>
        </div>
        <div className="decision-toolbar-end">
          {(site?.demoMode || site?.demoOnly) && (
            <span
              className="decision-demo"
              title={copy("演示 · 不可发布", "Demo · Not publishable")}
            >
              {copy("演示", "Demo")}
            </span>
          )}
          {canEdit && (
            <button
              type="button"
              className="decision-icon decision-undo"
              aria-label={copy("撤销", "Undo")}
              disabled={!history.length || patching}
              onClick={undo}
            >
              <RotateCcw size={16} aria-hidden="true" />
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className="decision-save"
              aria-label={copy("保存草稿", "Save draft")}
              disabled={!dirty || patching || conflict}
              onClick={() => void save()}
            >
              <Check size={17} aria-hidden="true" />
              <span>
                {patching ? copy("保存中…", "Saving…") : copy("保存", "Save")}
              </span>
            </button>
          )}
          {role === "admin" && site && !site.demoMode && !site.demoOnly && (
            <button
              type="button"
              className="decision-publish"
              aria-label={copy("发布上线", "Publish site")}
              onClick={() => visit("/sites/" + id + "/publishing")}
            >
              <Rocket size={16} aria-hidden="true" />
              <span>{copy("发布上线", "Publish")}</span>
            </button>
          )}
        </div>
      </header>
      {page && draft ? (
        <CanvasFrame
          key={page.key}
          baseDraft={page.initialDraft}
          html={page.html}
          draft={draft}
          pages={pages ?? []}
          assets={assets}
          viewport={viewport}
          canEdit={canEdit && !patching && !themeSaving}
          zh={zh}
          onDraft={change}
          onNavigate={selectPage}
          theme={effectiveTheme}
          command={command}
          suggestion={
            canEdit && site
              ? {
                  siteId: id,
                  siteRevision: site.revision,
                  pageId: page.page.id,
                  pageRevision: page.page.revision,
                  blocked: dirty || conflict || themePending || patching,
                }
              : undefined
          }
          checks={frameChecks}
          onFix={applyCheck}
        />
      ) : (
        <div className="decision-empty">
          {status ? (
            <p role="alert">{fallbackError(status, zh)}</p>
          ) : pages?.length === 0 ? (
            <OpeningScene
              id={id}
              zh={zh}
              canEdit={canEdit}
              siteName={site?.name}
              products={site?.productIds?.length ?? 0}
              pages={0}
              onIntakeDone={refreshWorkspace}
            />
          ) : (
            <p role="status">{copy("正在打开画布…", "Opening the canvas…")}</p>
          )}
          {status ? (
            <Link to={site ? "/sites/" + id : "/sites"}>
              {copy("返回建站", "Back to sites")}
            </Link>
          ) : null}
        </div>
      )}
      {((status && page) || saved) && (
        <div className="decision-feedback" role={status ? "alert" : "status"}>
          {status
            ? conflict
              ? copy(
                  "这个页面已在别处更新。本地修改仍在，重新载入前请先复制要保留的内容。",
                  "This page changed elsewhere. Your local draft is intact; copy anything you want to keep before reloading.",
                )
              : fallbackError(status, zh)
            : copy("草稿已保存", "Draft saved")}
          {conflict && (
            <button
              type="button"
              onClick={() => {
                if (mayExit()) {
                  void api<Site>(`/sites/${id}`)
                    .then(setSite)
                    .catch(() => undefined);
                  setReload((n) => n + 1);
                }
              }}
            >
              {copy("重新载入", "Reload page")}
            </button>
          )}
          <button
            type="button"
            aria-label={copy("关闭提示", "Dismiss message")}
            onClick={() => {
              setSaved(false);
              if (!conflict) setProblem(undefined);
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {themeMenu && page && (
        <section
          className="decision-theme-panel"
          aria-label={copy("站点主题", "Storefront styles")}
          onKeyDown={(e) => {
            if (e.key === "Escape") setThemeMenu(false);
          }}
        >
          <header>
            <strong>{copy("站点主题", "Storefront styles")}</strong>
            <button
              className="decision-icon"
              type="button"
              aria-label={copy("关闭主题", "Close styles")}
              onClick={() => setThemeMenu(false)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </header>
          {themeChoices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              aria-pressed={effectiveTheme === choice.key}
              data-style={choice.key}
              onClick={() => {
                if (isTheme(choice.key)) setTheme(choice.key);
              }}
            >
              {choice[zh ? "zh" : "en"]}
            </button>
          ))}
          {themePending && (
            <p>
              {copy(
                "正在试穿；保存主题后才影响全站。",
                "Preview only until the theme is applied to the entire site.",
              )}
            </p>
          )}
          {role === "admin" && site?.language === "en" && !site?.demoOnly && (
            <label className="decision-recipe">
              <span>{copy("首页配方", "Homepage recipe")}</span>
              <select
                value={
                  (recipe === undefined ? site.storefrontRecipe : recipe) ?? ""
                }
                onChange={(event) =>
                  setRecipe(
                    event.target.value === "coffee-home-v1"
                      ? "coffee-home-v1"
                      : null,
                  )
                }
              >
                <option value="">
                  {copy("通用建站", "General storefront")}
                </option>
                <option value="coffee-home-v1">
                  {copy(
                    "商用咖啡设备 · 七板块",
                    "Commercial coffee equipment · seven sections",
                  )}
                </option>
              </select>
            </label>
          )}
          {role === "admin" && (
            <button
              type="button"
              disabled={
                !themePending || dirty || themeSaving || conflict || !canEdit
              }
              onClick={() => void applyTheme()}
            >
              {themeSaving
                ? copy("正在保存风格…", "Applying style…")
                : copy("应用到全站", "Apply to all pages")}
            </button>
          )}
          {themePending && (
            <button
              type="button"
              onClick={() => {
                setTheme(undefined);
                setRecipe(undefined);
              }}
            >
              {copy("取消试穿", "End preview")}
            </button>
          )}
        </section>
      )}
      {showCheck && page && (
        <section
          className="decision-check"
          aria-label={copy("买家体检结果", "Buyer readiness checks")}
        >
          <div>
            <h2>{copy("买家就绪度", "Buyer readiness")}</h2>
            <button
              className="decision-icon"
              type="button"
              aria-label={copy("关闭体检", "Close checkup")}
              onClick={() => setShowCheck(false)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {currentCheckup?.readiness != null ? (
            <p>
              <strong>{currentCheckup.readiness}/100</strong>{" "}
              {pendingDraftCheckup
                ? copy(
                    "未保存草稿的结构检查，不是转化率；截图审查待复检。",
                    "Structural checks for this unsaved draft, not a conversion rate. Screenshots need a new review.",
                  )
                : copy(
                    "基于当前已保存页面的结构检查，不是转化率。",
                    "Structural checks on the saved page, not a conversion rate.",
                  )}
            </p>
          ) : (
            <p role="status">
              {themePending
                ? copy(
                    "正在试穿风格；应用到本站后可重新体检。",
                    "Style preview is not applied yet. Apply it before checking again.",
                  )
                : checkupError
                  ? copy(
                      "体检暂时不可用，重新载入页面后再试。",
                      "Checks are unavailable. Reload the page and retry.",
                    )
                  : dirty
                    ? copy(
                        "正在计算草稿结构分；截图审查待复检。",
                        "Checking this draft; screenshots need a new review.",
                      )
                    : copy(
                        "正在读取当前页面的体检…",
                        "Reading the current page checks…",
                      )}
            </p>
          )}
          {activeCheckup?.matchedReport ? (
            <p>
              {activeCheckup.matchedReport.reviewMode === "visual"
                ? copy("截图审查", "Screenshot review")
                : activeCheckup.matchedReport.reviewMode === "text"
                  ? copy(
                      "文字审查（人工复看截图）",
                      "Text review (inspect screenshots yourself)",
                    )
                  : copy("结构审查", "Structural review")}
              {activeCheckup.matchedReport.structuralScore != null &&
                ` · ${activeCheckup.matchedReport.structuralScore}/5`}
            </p>
          ) : (
            activeCheckup && (
              <p>
                {copy(
                  "当前版本没有匹配的截图审查。",
                  "No screenshot review matches this revision.",
                )}
              </p>
            )
          )}
          {frameChecks.length > 0 && (
            <ul>
              {frameChecks.map((check) => (
                <li key={check.id}>
                  {check.message}{" "}
                  {activeCheckup && canEdit && check.action && (
                    <button type="button" onClick={() => applyCheck(check)}>
                      {copy("一键修复", "Apply fix")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && !dirty && !themePending && (
            <div className="decision-check-run">
              <label>
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                {copy(
                  "同意发起当前页审查及可能的 AI 用量",
                  "Consent to review this page and possible AI use",
                )}
              </label>
              <button
                type="button"
                disabled={
                  !consent ||
                  patching ||
                  review?.status === "queued" ||
                  review?.status === "running"
                }
                onClick={() => void queueReview()}
              >
                {review?.status === "queued" || review?.status === "running"
                  ? copy("审查中…", "Reviewing…")
                  : copy("发起截图审查", "Review screenshots")}
              </button>
            </div>
          )}
          {(review?.status === "failed" ||
            review?.status === "paused" ||
            review?.status === "cancelled") && (
            <p>
              {copy(
                "本次截图审查未完成。",
                "The screenshot review did not finish.",
              )}
            </p>
          )}
        </section>
      )}
      {canEdit && page && (
        <ActionCapsule
          zh={zh}
          onCommand={handleCommand}
          onUpload={() => {
            void api<{ items: CanvasAsset[] }>("/assets?kind=image&limit=100")
              .then((value) => setAssets(value.items))
              .catch(() => undefined);
          }}
        />
      )}
      {commandMessage && (
        <div className="decision-feedback" role="status">
          {commandMessage}
          <button
            type="button"
            aria-label={copy("关闭提示", "Dismiss message")}
            onClick={() => setCommandMessage("")}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
      <dialog
        ref={drawerRef}
        className="decision-drawer"
        aria-label={copy("工作区菜单", "Workspace menu")}
        onClose={() => {
          // The native modal already restored focus before dispatching close.
          setDrawer(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) setDrawer(false);
        }}
      >
        <div className="decision-drawer-content">
          <header className="dc-drawer-head">
            <div className="dc-drawer-brand">
              <span className="dc-brand-mark" aria-hidden="true">
                GS
              </span>
              <div className="dc-brand-text">
                <strong>GlobalSite</strong>
                <span>{copy("实时画布", "Live Canvas")}</span>
              </div>
            </div>
            <button
              className="decision-icon dc-drawer-close"
              type="button"
              aria-label={copy("关闭菜单", "Close menu")}
              onClick={() => setDrawer(false)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </header>

          {site && (
            <div className="dc-site-card">
              <div className="dc-site-card-top">
                <span className="dc-site-avatar" aria-hidden="true">
                  {site.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="dc-site-meta">
                  <strong>{site.name}</strong>
                  <span>
                    {(site.language ?? "en").toUpperCase()}
                    {" · "}
                    {themeChoices.find((c) => c.key === effectiveTheme)?.[
                      zh ? "zh" : "en"
                    ] ?? copy("标准风格", "Standard")}
                  </span>
                </div>
              </div>
              <div className="dc-site-quick">
                <button
                  type="button"
                  onClick={() => visit("/sites/" + id)}
                >
                  <LayoutGrid size={13} aria-hidden="true" />
                  <span>{copy("站点工作台", "Workspace")}</span>
                </button>
                {role === "admin" && !site.demoMode && !site.demoOnly && (
                  <button
                    type="button"
                    className="is-accent"
                    onClick={() => visit("/sites/" + id + "/publishing")}
                  >
                    <Rocket size={13} aria-hidden="true" />
                    <span>{copy("发布上线", "Publish")}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="dc-drawer-scroll">
            {pages && pages.length > 0 && (
              <div className="dc-drawer-group">
                <div className="dc-drawer-label">
                  <span>{copy("站点页面", "Site Pages")}</span>
                  <small>{pages.length}</small>
                </div>
                <div className="dc-drawer-list">
                  {pages.map((item) => {
                    const active = item.id === pageId;
                    const label =
                      item.presentation?.navigationLabel || item.title;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="dc-nav-item"
                        aria-current={active ? "page" : undefined}
                        onClick={() => {
                          selectPage(item.id);
                          setDrawer(false);
                        }}
                      >
                        <FileText size={14} aria-hidden="true" />
                        <span className="dc-nav-copy">
                          <strong>{label}</strong>
                          <small>{item.path}</small>
                        </span>
                        <span
                          className={
                            "dc-page-dot " +
                            (item.status === "approved"
                              ? "is-ok"
                              : "is-pending")
                          }
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {site && (
              <div className="dc-drawer-group">
                <div className="dc-drawer-label">
                  <span>{copy("当前站点", "Current Site")}</span>
                </div>
                <div className="dc-drawer-list">
                  <button
                    type="button"
                    className="dc-nav-item"
                    onClick={() => visit("/sites/" + id + "?tab=guide")}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>{copy("建站向导", "Site Guide")}</span>
                  </button>
                  <button
                    type="button"
                    className="dc-nav-item"
                    onClick={() => visit("/sites/" + id + "?tab=planning")}
                  >
                    <Network size={14} aria-hidden="true" />
                    <span>{copy("页面结构", "Site Structure")}</span>
                  </button>
                  {pageId && (
                    <button
                      type="button"
                      className="dc-nav-item"
                      onClick={() => visit("/pages/" + pageId)}
                    >
                      <Layers3 size={14} aria-hidden="true" />
                      <span>{copy("打开精修编辑器", "Page Editor")}</span>
                      <ArrowUpRight
                        size={12}
                        className="dc-nav-ext"
                        aria-hidden="true"
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    className="dc-nav-item"
                    onClick={() =>
                      visit("/sites/" + id + "/inquiry-settings")
                    }
                  >
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>{copy("询盘表单设置", "Inquiry Settings")}</span>
                  </button>
                </div>
              </div>
            )}

            <nav
              className="dc-drawer-group"
              aria-label={copy("工作区导航", "Workspace navigation")}
            >
              <div className="dc-drawer-label">
                <span>{copy("工作区", "Workspace")}</span>
              </div>
              <div className="dc-drawer-list">
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/workspace")}
                >
                  <LayoutDashboard size={14} aria-hidden="true" />
                  <span>{copy("工作台总览", "Overview")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/sites")}
                >
                  <Globe2 size={14} aria-hidden="true" />
                  <span>{copy("建站", "Sites")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/products")}
                >
                  <Boxes size={14} aria-hidden="true" />
                  <span>{copy("产品库", "Products")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/assets")}
                >
                  <FileStack size={14} aria-hidden="true" />
                  <span>{copy("素材与图片", "Assets")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/facts")}
                >
                  <BookOpenCheck size={14} aria-hidden="true" />
                  <span>{copy("公司资料", "Company Facts")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/inquiries")}
                >
                  <Inbox size={14} aria-hidden="true" />
                  <span>{copy("询盘", "Inquiries")}</span>
                </button>
                <button
                  type="button"
                  className="dc-nav-item"
                  onClick={() => visit("/settings")}
                >
                  <Settings size={14} aria-hidden="true" />
                  <span>{copy("设置", "Settings")}</span>
                </button>
              </div>
            </nav>
          </div>

          {site && (
            <footer className="dc-drawer-foot">
              <button
                type="button"
                className="decision-drawer-back dc-foot-btn"
                onClick={() => visit("/sites/" + id)}
              >
                <LayoutGrid size={14} aria-hidden="true" />
                <span>{copy("返回此站工作台", "Open this site workspace")}</span>
              </button>
            </footer>
          )}
        </div>
      </dialog>
    </main>
  );
}
