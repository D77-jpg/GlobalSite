import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { readSite, rememberSite } from "../current-site";

export type SpatialSiteSummary = {
  id: string;
  name: string;
  language?: string;
  status?: string;
  productIds?: string[];
  planConfirmed?: boolean;
  skillId?: string | null;
  storefrontTheme?: string | null;
  designDirection?: { key?: string; composition?: { pack?: string } } | null;
};

export type SpatialDrawerKind =
  | "products"
  | "assets"
  | "facts"
  | "website-reads"
  | "runs"
  | "sitemap";

export type SpatialModalKind = "publish" | "settings";

export type SpatialSettingsTab =
  | "site"
  | "inquiry"
  | "ai"
  | "organization"
  | "members"
  | "usage"
  | "security";

export type SitePageStats = {
  total: number;
  approved: number;
  pending: number;
};

type SpatialShellContextValue = {
  sites: SpatialSiteSummary[];
  currentSiteId: string;
  currentSite: SpatialSiteSummary | null;
  pageStats: SitePageStats | null;
  selectSite: (siteId: string) => void;
  refreshSites: () => void;
  drawer: SpatialDrawerKind | null;
  openDrawer: (kind: SpatialDrawerKind, siteId?: string) => void;
  closeDrawer: () => void;
  modal: SpatialModalKind | null;
  settingsTab: SpatialSettingsTab;
  setSettingsTab: (tab: SpatialSettingsTab) => void;
  openModal: (kind: SpatialModalKind, tab?: SpatialSettingsTab) => void;
  closeModal: () => void;
  overlayTick: number;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  xrayEnabled: boolean;
  setXrayEnabled: (enabled: boolean) => void;
  toggleXray: () => void;
  activeCockpitPageId: string;
  setActiveCockpitPageId: (pageId: string) => void;
};

const SpatialShellContext = createContext<SpatialShellContextValue>({
  sites: [],
  currentSiteId: "",
  currentSite: null,
  pageStats: null,
  selectSite: () => {},
  refreshSites: () => {},
  drawer: null,
  openDrawer: () => {},
  closeDrawer: () => {},
  modal: null,
  settingsTab: "site",
  setSettingsTab: () => {},
  openModal: () => {},
  closeModal: () => {},
  overlayTick: 0,
  commandOpen: false,
  setCommandOpen: () => {},
  xrayEnabled: false,
  setXrayEnabled: () => {},
  toggleXray: () => {},
  activeCockpitPageId: "",
  setActiveCockpitPageId: () => {},
});

export function useSpatialShell() {
  return useContext(SpatialShellContext);
}

export function SpatialShellProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();

  const [sites, setSites] = useState<SpatialSiteSummary[]>([]);
  const [reloadTick, setReloadTick] = useState(0);
  const [pageStats, setPageStats] = useState<SitePageStats | null>(null);
  const [drawer, setDrawer] = useState<SpatialDrawerKind | null>(null);
  const [modal, setModal] = useState<SpatialModalKind | null>(null);
  const [settingsTab, setSettingsTab] = useState<SpatialSettingsTab>("site");
  const [overlayTick, setOverlayTick] = useState(0);
  const [commandOpen, setCommandOpen] = useState(false);
  const [xrayEnabled, setXrayEnabled] = useState(false);
  const [activeCockpitPageId, setActiveCockpitPageId] = useState("");

  const routeSite = /^\/sites\/([a-f0-9]{24})(?:\/|$)/.exec(
    location.pathname,
  )?.[1];
  const savedSite = readSite();
  const currentSiteId =
    routeSite ??
    (sites.some((s) => s.id === savedSite) ? savedSite : undefined) ??
    sites[0]?.id ??
    "";

  const currentSite = useMemo(
    () => sites.find((s) => s.id === currentSiteId) ?? null,
    [sites, currentSiteId],
  );

  useEffect(() => {
    if (routeSite) rememberSite(routeSite);
  }, [routeSite]);

  const reloadBucket =
    location.pathname === "/sites" || location.pathname === "/sites/new"
      ? location.pathname
      : routeSite ?? "default";

  useEffect(() => {
    let alive = true;
    api<{ items: SpatialSiteSummary[] }>("/sites?limit=50")
      .then((res) => {
        if (alive) setSites(res.items ?? []);
      })
      .catch(() => {
        if (alive) setSites([]);
      });
    return () => {
      alive = false;
    };
  }, [reloadBucket, reloadTick]);

  useEffect(() => {
    if (!currentSiteId) {
      setPageStats(null);
      return;
    }
    let alive = true;
    api<{ items: Array<{ status?: string }> }>(`/sites/${currentSiteId}/pages`)
      .then((res) => {
        if (!alive) return;
        const items = res.items ?? [];
        const approved = items.filter((p) => p.status === "approved").length;
        setPageStats({
          total: items.length,
          approved,
          pending: Math.max(0, items.length - approved),
        });
      })
      .catch(() => {
        if (alive) setPageStats(null);
      });
    return () => {
      alive = false;
    };
  }, [currentSiteId, location.pathname, location.search]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((v) => !v);
      } else if (e.key === "Escape") {
        setCommandOpen(false);
        setModal((prev) => {
          if (prev) setOverlayTick((t) => t + 1);
          return null;
        });
        setDrawer((prev) => {
          if (prev) setOverlayTick((t) => t + 1);
          return null;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectSite = useCallback(
    (siteId: string) => {
      rememberSite(siteId);
      setActiveCockpitPageId("");
      if (/\/cockpit\/?$/.test(location.pathname)) {
        navigate(`/sites/${siteId}/cockpit`);
      } else {
        navigate(`/sites/${siteId}/spatial`);
      }
    },
    [navigate, location.pathname],
  );

  const toggleXray = useCallback(() => {
    setXrayEnabled((v) => !v);
  }, []);

  const refreshSites = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  const openDrawer = useCallback((kind: SpatialDrawerKind, siteId?: string) => {
    if (siteId) rememberSite(siteId);
    setModal(null);
    setDrawer(kind);
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawer((prev) => {
      if (prev) setOverlayTick((t) => t + 1);
      return null;
    });
  }, []);

  const openModal = useCallback(
    (kind: SpatialModalKind, tab?: SpatialSettingsTab) => {
      setDrawer(null);
      if (tab) setSettingsTab(tab);
      setModal(kind);
    },
    [],
  );

  const closeModal = useCallback(() => {
    setModal((prev) => {
      if (prev) setOverlayTick((t) => t + 1);
      return null;
    });
  }, []);

  const value = useMemo<SpatialShellContextValue>(
    () => ({
      sites,
      currentSiteId,
      currentSite,
      pageStats,
      selectSite,
      refreshSites,
      drawer,
      openDrawer,
      closeDrawer,
      modal,
      settingsTab,
      setSettingsTab,
      openModal,
      closeModal,
      overlayTick,
      commandOpen,
      setCommandOpen,
      xrayEnabled,
      setXrayEnabled,
      toggleXray,
      activeCockpitPageId,
      setActiveCockpitPageId,
    }),
    [
      sites,
      currentSiteId,
      currentSite,
      pageStats,
      selectSite,
      refreshSites,
      drawer,
      openDrawer,
      closeDrawer,
      modal,
      settingsTab,
      openModal,
      closeModal,
      overlayTick,
      commandOpen,
      xrayEnabled,
      toggleXray,
      activeCockpitPageId,
    ],
  );

  return (
    <SpatialShellContext.Provider value={value}>
      {children}
    </SpatialShellContext.Provider>
  );
}
