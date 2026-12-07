import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type PageName =
  | "overview"
  | "sites"
  | "site"
  | "tickets"
  | "ticket"
  | "plans"
  | "build"
  | "buildjob"
  | "warehouse"
  | "map"
  | "dispatch"
  | "assets"
  | "reports"
  | "users"
  | "prd"
  | "field";

export const validPages = new Set<PageName>([
  "overview",
  "sites",
  "site",
  "tickets",
  "ticket",
  "plans",
  "build",
  "buildjob",
  "warehouse",
  "map",
  "dispatch",
  "assets",
  "reports",
  "users",
  "prd",
  "field",
]);

export const phoneRoutes = new Set<PageName>([
  "field",
  "tickets",
  "ticket",
  "map",
  "sites",
  "site",
  "build",
  "buildjob",
  "warehouse",
  "users",
]);

export function buildHashUrl(page: PageName, values: Record<string, string | number | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && v !== null && String(v) !== "") {
      params.set(k, String(v));
    }
  }
  return "#/" + page + (params.size ? "?" + params.toString() : "");
}

export function parseHashRoute(phonePage: boolean): { page: PageName; params: Record<string, string> } {
  const [rawPage, query] = location.hash.startsWith("#/") ? location.hash.slice(2).split("?") : [];
  const fallback: PageName = phonePage ? "field" : "overview";
  const candidate = (rawPage || fallback) as PageName;
  let page: PageName = validPages.has(candidate) ? candidate : fallback;
  if (phonePage && !phoneRoutes.has(page)) page = "field";
  const params = Object.fromEntries(new URLSearchParams(query || ""));
  return { page, params };
}

export const desktopReturnKey = "rixun-desktop-return";

export function getDesktopEntry(): string {
  return "./";
}

export function getMobileEntry(accountName?: string): string {
  return accountName ? "mobile" : "mobile.html";
}

export function getDesktopReturnHref(): string {
  try {
    const target = sessionStorage.getItem(desktopReturnKey);
    if (target?.startsWith("#/")) {
      const candidate = target.slice(2).split("?")[0] as PageName;
      if (validPages.has(candidate) && candidate !== "field") {
        return getDesktopEntry() + target;
      }
    }
  } catch {
    // ignore
  }
  return getDesktopEntry() + buildHashUrl("overview");
}

interface RouterContextValue {
  page: PageName;
  params: Record<string, string>;
  phonePage: boolean;
  navigate: (page: PageName, params?: Record<string, string | number | undefined>) => void;
  navigateHref: (href: string) => void;
  setQuery: (values: Record<string, string | number | undefined>, replace?: boolean) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

export const RouterProvider: React.FC<{
  phonePage: boolean;
  accountName?: string;
  children: React.ReactNode;
}> = ({ phonePage, accountName, children }) => {
  const [state, setState] = useState(() => parseHashRoute(phonePage));

  useEffect(() => {
    const sync = () => {
      const parsed = parseHashRoute(phonePage);
      if (!phonePage && (parsed.page === "field" || (parsed.params.mobile === "1" && phoneRoutes.has(parsed.page)))) {
        const nextParams = { ...parsed.params };
        delete nextParams.mobile;
        location.replace(getMobileEntry(accountName) + buildHashUrl(parsed.page, nextParams));
        return;
      }
      if (!phonePage) {
        try {
          sessionStorage.setItem(desktopReturnKey, buildHashUrl(parsed.page, parsed.params));
        } catch {
          // ignore
        }
      }
      setState(parsed);
    };

    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [phonePage, accountName]);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("main")?.scrollTo(0, 0);
  }, [state.page, state.params.id]);

  const navigate = useCallback(
    (nextPage: PageName, nextParams: Record<string, string | number | undefined> = {}) => {
      const targetHash = buildHashUrl(nextPage, nextParams);
      if (targetHash !== location.hash) {
        location.hash = targetHash;
      } else {
        setState(parseHashRoute(phonePage));
      }
    },
    [phonePage]
  );

  const navigateHref = useCallback(
    (href: string) => {
      if (href.startsWith("#/")) {
        if (href !== location.hash) location.hash = href;
        else setState(parseHashRoute(phonePage));
      } else {
        location.href = href;
      }
    },
    [phonePage]
  );

  const setQuery = useCallback(
    (values: Record<string, string | number | undefined>, replace = true) => {
      const current = parseHashRoute(phonePage);
      const nextParams: Record<string, string> = { ...current.params };
      if (current.page === "map" && values.mode && values.mode !== current.params.mode) {
        for (const key of ["k", "near", "lat", "lng", "radius", "when", "phase", "term", "focus"]) {
          delete nextParams[key];
        }
      }
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined || value === null || String(value) === "") {
          delete nextParams[key];
        } else {
          nextParams[key] = String(value);
        }
      }
      const nextHash = buildHashUrl(current.page, nextParams);
      if (replace) {
        history.replaceState(null, "", nextHash);
        if (!phonePage) {
          try {
            sessionStorage.setItem(desktopReturnKey, nextHash);
          } catch {
            // ignore
          }
        }
        setState({ page: current.page, params: nextParams });
      } else {
        location.hash = nextHash;
      }
    },
    [phonePage]
  );

  const value = useMemo(
    () => ({ ...state, phonePage, navigate, navigateHref, setQuery }),
    [state, phonePage, navigate, navigateHref, setQuery]
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
};

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error("useRouter must be used within RouterProvider");
  return ctx;
}
