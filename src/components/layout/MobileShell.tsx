import React from "react";
import {
  ArrowLeft,
  ClipboardList,
  HardHat,
  Map as MapIcon,
  Menu,
  Monitor,
  Smartphone,
  Sun,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { buildHashUrl, getDesktopReturnHref, useRouter, type PageName } from "@/router/hash-router";
import { canViewPage, homePage } from "@/lib/access";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";

const routeToMobileNav = (page: PageName): PageName => {
  if (page === "site") return "sites";
  if (page === "ticket") return "tickets";
  if (page === "buildjob") return "build";
  return page;
};

export const MobileShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { page, navigate } = useRouter();
  const { t } = useI18n();
  const { tech, setModal, currentUser } = useOps();
  const role = currentUser?.role;
  const home = homePage(role, true);

  const active = routeToMobileNav(page);
  const isSubPage = page !== active;

  const titles: Record<string, string> = {
    field: "日巡现场",
    tickets: "工单管理",
    map: "运维地图",
    sites: "站点档案",
    build: role === "surveyor" ? "我的勘查" : "勘查与施工",
    warehouse: "仓库管理",
    users: role === "admin" ? "账号管理" : "我的账号",
  };
  const heading = titles[active] || "日巡现场";

  return (
    <div className="min-h-dvh bg-slate-100 md:grid md:place-items-center md:bg-[radial-gradient(ellipse_at_50%_15%,#e2e8f0,#f1f5f9_65%)] md:p-4">
      <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#F5F7FA] md:h-[min(844px,calc(100dvh-32px))] md:w-[412px] md:rounded-[28px] md:border md:border-slate-300/90 md:shadow-2xl">
        {/* Top Mobile Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {isSubPage ? (
              <a
                href={buildHashUrl(active, active === "tickets" ? { owner: tech } : {})}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(active, active === "tickets" ? { owner: tech } : {});
                }}
                aria-label={t("返回")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200/70"
              >
                <ArrowLeft className="h-4 w-4" />
              </a>
            ) : (
              <a
                href={buildHashUrl(home)}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(home);
                }}
                aria-label={t("移动工作台")}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white"
              >
                <Sun className="h-[18px] w-[18px]" />
              </a>
            )}
            <strong className="truncate text-[15px] font-semibold text-slate-900">
              {t(heading)}
            </strong>
          </div>

          <a
            href={getDesktopReturnHref()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
          >
            <Monitor className="h-3.5 w-3.5" />
            <span>{t("电脑版")}</span>
          </a>
        </header>

        {/* Scrollable Content */}
        <main id="main" tabIndex={-1} className="thin-scroll flex-1 overflow-y-auto overscroll-y-contain p-3.5 focus:outline-none">
          {children}
        </main>

        {/* 5-Tab Bottom Nav */}
        <nav
          aria-label={t("移动导航")}
          className="flex shrink-0 border-t border-slate-200 bg-white px-1.5 pb-[max(6px,env(safe-area-inset-bottom))] pt-1.5"
        >
          {(
            [
              ["field", "现场", Smartphone, {}],
              ["tickets", "工单", ClipboardList, { owner: tech }],
              ["map", "地图", MapIcon, {}],
              ["sites", "站点", Sun, {}],
              ...(role === "surveyor" ? [["build", "我的勘查", HardHat, {}]] : []),
            ] as [PageName, string, React.FC<{ className?: string }>, Record<string, string>][]
          ).filter(([id]) => canViewPage(role, id)).map(([id, label, Icon, q]) => {
            const isActive = active === id;
            return (
              <a
                key={id}
                href={buildHashUrl(id, q)}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(id, q);
                }}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition-colors",
                  isActive ? "bg-emerald-50 text-emerald-700" : "text-slate-500 hover:bg-slate-50"
                )}
              >
                <Icon className={cn("h-[18px] w-[18px]", isActive && "text-emerald-600")} />
                <span className="truncate">{t(label)}</span>
              </a>
            );
          })}
          <button
            type="button"
            onClick={() => setModal({ type: "more-menu" })}
            className={cn(
              "flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition-colors",
              !["field", "tickets", "map", "sites"].includes(active)
                ? "bg-emerald-50 text-emerald-700"
                : "text-slate-500 hover:bg-slate-50"
            )}
          >
            <Menu className="h-[18px] w-[18px]" />
            <span className="truncate">{t("更多")}</span>
          </button>
        </nav>
      </div>
    </div>
  );
};
