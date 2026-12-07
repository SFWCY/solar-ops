import React from "react";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Cloud,
  CloudOff,
  Database,
  FileText,
  Globe,
  HardHat,
  KeyRound,
  LayoutGrid,
  LogOut,
  Map as MapIcon,
  Menu,
  PanelsTopLeft,
  RefreshCw,
  Repeat2,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  TrendingUp,
  Users,
  Warehouse,
} from "lucide-react";
import { locales, useI18n } from "@/i18n";
import { buildHashUrl, getMobileEntry, useRouter, type PageName } from "@/router/hash-router";
import { canViewPage, homePage, roleLabels } from "@/lib/access";
import { isOpenTicket } from "@/lib/geo";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import type { Language } from "@/types/ops";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/Overlay";
import { EmptyState } from "@/components/ui/Feedback";

interface NavDef {
  id: PageName;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const navGroups: { heading: string; items: NavDef[] }[] = [
  {
    heading: "运营",
    items: [
      { id: "overview", label: "运营总览", icon: LayoutGrid },
      { id: "sites", label: "站点档案", icon: Sun },
      { id: "tickets", label: "工单管理", icon: ClipboardList },
      { id: "plans", label: "巡检计划", icon: Repeat2 },
    ],
  },
  {
    heading: "建设交付",
    items: [
      { id: "build", label: "勘查与施工", icon: HardHat },
      { id: "warehouse", label: "仓库管理", icon: Warehouse },
    ],
  },
  {
    heading: "现场",
    items: [
      { id: "map", label: "运维地图", icon: MapIcon },
      { id: "dispatch", label: "人员调度", icon: CalendarDays },
    ],
  },
  {
    heading: "记录与分析",
    items: [
      { id: "assets", label: "质保与备件", icon: ShieldCheck },
      { id: "reports", label: "运维报告", icon: TrendingUp },
    ],
  },
  {
    heading: "系统管理",
    items: [{ id: "users", label: "账号管理", icon: Users }],
  },
];

const routeToNav = (page: PageName): PageName => {
  if (page === "site") return "sites";
  if (page === "ticket") return "tickets";
  if (page === "buildjob") return "build";
  return page;
};

export const BrandMark: React.FC<{ className?: string }> = ({ className }) => (
  <span
    className={cn(
      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-hairline",
      className
    )}
  >
    <Sun className="h-[18px] w-[18px]" />
  </span>
);

export const DesktopShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { page, navigate, navigateHref } = useRouter();
  const { lang, setLang, t, fmt } = useI18n();
  const {
    db,
    accountName,
    currentUser,
    syncStatus,
    offlinePendingCount,
    offlineConflictCount,
    legacyOfflineRecords,
    refreshFromServer,
    reminders,
    stockAlerts,
    setModal,
    logout,
  } = useOps();

  const role = currentUser?.role;
  const home = homePage(role, false);
  const allowedGroups = navGroups.map((group) => ({
    ...group,
    items: group.items.filter((item) => canViewPage(role, item.id)),
  })).filter((group) => group.items.length);
  const activeNav = routeToNav(page);
  const openTicketsCount = db.tickets.filter(isOpenTicket).length;
  const mobileEntry = getMobileEntry(accountName);

  const allLabels: Record<string, string> = {
    overview: "运营总览",
    sites: "站点档案",
    tickets: "工单管理",
    plans: "巡检计划",
    build: "勘查与施工",
    warehouse: "仓库管理",
    map: "运维地图",
    dispatch: "人员调度",
    assets: "质保与备件",
    reports: "运维报告",
    users: "账号管理",
    prd: "产品需求文档",
  };

  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900 md:grid md:grid-cols-[232px_minmax(0,1fr)]">
      {/* Desktop Sidebar */}
      <aside
        aria-label={t("导航")}
        className="no-print sticky top-0 hidden h-dvh flex-col border-r border-slate-200/90 bg-white px-3 py-4 md:flex"
      >
        <a
          href={buildHashUrl(home)}
          onClick={(e) => {
            e.preventDefault();
            navigate(home);
          }}
          className="mb-5 flex items-center gap-2.5 px-2 py-1 text-slate-900 no-underline hover:opacity-90"
        >
          <BrandMark />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold leading-tight tracking-tight text-slate-900">
              {t("日巡")}
            </div>
            <div className="truncate text-[11.5px] text-slate-500">{t("光伏运维管理")}</div>
          </div>
        </a>

        <div className="thin-scroll flex-1 space-y-5 overflow-y-auto pr-0.5">
          {allowedGroups.map((group) => (
            <nav key={group.heading} aria-label={t(group.heading)} className="space-y-0.5">
              <div className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                {t(group.heading)}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                const badgeCount =
                  item.id === "tickets" && openTicketsCount > 0
                    ? openTicketsCount
                    : item.id === "warehouse" && stockAlerts.length > 0
                      ? stockAlerts.length
                      : null;

                return (
                  <a
                    key={item.id}
                    href={buildHashUrl(item.id)}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(item.id);
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "group relative flex h-9 items-center justify-between gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
                      isActive
                        ? "bg-emerald-50/90 text-emerald-800"
                        : "text-slate-600 hover:bg-slate-100/70 hover:text-slate-900"
                    )}
                  >
                    {isActive && (
                      <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-emerald-600" />
                    )}
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          isActive ? "text-emerald-600" : "text-slate-400 group-hover:text-slate-600"
                        )}
                      />
                      <span className="truncate">{t(item.id === "users" && role && role !== "admin" ? "我的账号" : item.id === "build" && role === "surveyor" ? "我的勘查" : item.label)}</span>
                    </span>
                    {badgeCount !== null && (
                      <span
                        className={cn(
                          "tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                          item.id === "warehouse"
                            ? "bg-rose-50 text-rose-700"
                            : isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {fmt(badgeCount)}
                      </span>
                    )}
                  </a>
                );
              })}
            </nav>
          ))}
        </div>

        <div className="mt-3 space-y-1 border-t border-slate-100 pt-3">
          {canViewPage(role, "prd") && <a
            href={buildHashUrl("prd")}
            onClick={(e) => {
              e.preventDefault();
              navigate("prd");
            }}
            aria-current={activeNav === "prd" ? "page" : undefined}
            className={cn(
              "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
              activeNav === "prd"
                ? "bg-emerald-50/90 text-emerald-800"
                : "text-slate-600 hover:bg-slate-100/70 hover:text-slate-900"
            )}
          >
            {activeNav === "prd" && (
              <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-emerald-600" />
            )}
            <FileText
              className={cn("h-4 w-4 shrink-0", activeNav === "prd" ? "text-emerald-600" : "text-slate-400")}
            />
            <span className="truncate">{t("产品需求文档")}</span>
          </a>}

          <button
            type="button"
            onClick={() => setModal({ type: "demo-info" })}
            className={cn(
              "flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs transition-colors",
              offlineConflictCount > 0 || legacyOfflineRecords.length > 0
                ? "bg-amber-50 text-amber-900 hover:bg-amber-100"
                : "text-slate-500 hover:bg-slate-100/70 hover:text-slate-800"
            )}
          >
            <span className="flex items-center gap-2">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  offlineConflictCount > 0
                    ? "bg-rose-500"
                    : legacyOfflineRecords.length > 0
                      ? "bg-amber-500"
                      : "bg-amber-400"
                )}
              />
              <span>{t("数据管理")}</span>
            </span>
            {(offlineConflictCount > 0 || legacyOfflineRecords.length > 0) && (
              <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                {fmt(offlineConflictCount + legacyOfflineRecords.length)}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-col">
        {/* Sticky Topbar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md lg:px-7">
          <div className="flex min-w-0 items-center gap-2 text-[13px]">
            <PanelsTopLeft className="hidden h-4 w-4 shrink-0 text-slate-400 sm:block" />
            <span className="hidden truncate text-slate-500 sm:inline">{t("泰国项目")}</span>
            <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-slate-400 sm:block" />
            <strong className="truncate font-semibold text-slate-900">
              {t(allLabels[activeNav] || "日巡")}
            </strong>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => setModal({ type: "global-search" })}
              aria-label={t("搜索站点或工单")}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 text-[12.5px] text-slate-500 transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-800 sm:min-w-[190px] sm:justify-between"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <span className="hidden sm:inline">{t("搜索站点或工单")}</span>
              </span>
              <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-500 lg:inline-block">
                {isMac ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>

            {/* Radix Language Select (Zero native <select>) */}
            <Select
              value={lang}
              onValueChange={(val) => setLang(val as Language)}
              ariaLabel={t("界面语言")}
              prefixIcon={<Globe className="h-3.5 w-3.5 text-slate-400" />}
              triggerClassName="h-9 px-2.5 text-[12.5px]"
              options={Object.entries(locales).map(([code, item]) => ({
                value: code,
                label: item.label,
              }))}
            />

            {/* Switch to standalone Mobile View */}
            <a
              href={mobileEntry}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12.5px] font-medium text-slate-700 shadow-hairline transition-colors hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("移动版")}</span>
            </a>

            {accountName && (
              <button
                type="button"
                onClick={() =>
                  offlineConflictCount > 0 || legacyOfflineRecords.length > 0
                    ? setModal({ type: "demo-info" })
                    : void refreshFromServer(false)
                }
                title={
                  offlineConflictCount > 0 || legacyOfflineRecords.length > 0
                    ? t("查看并核对本地冲突或遗留离线记录")
                    : t("点击立即刷新服务端数据")
                }
                className={cn(
                  "hidden h-9 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium shadow-hairline transition-colors sm:inline-flex",
                  syncStatus === "synced" && offlinePendingCount === 0 && offlineConflictCount === 0 && legacyOfflineRecords.length === 0
                    ? "border-emerald-200/80 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/70"
                    : offlineConflictCount > 0 || syncStatus === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : syncStatus === "syncing"
                        ? "border-sky-200 bg-sky-50 text-sky-700"
                        : "border-amber-200 bg-amber-50 text-amber-700"
                )}
              >
                {syncStatus === "syncing" ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : syncStatus === "offline" || syncStatus === "error" || offlinePendingCount > 0 || offlineConflictCount > 0 ? (
                  <CloudOff className="h-3.5 w-3.5" />
                ) : (
                  <Cloud className="h-3.5 w-3.5" />
                )}
                <span className="hidden lg:inline">
                  {offlineConflictCount > 0
                    ? `${t("冲突待核对")} (${fmt(offlineConflictCount)})`
                    : legacyOfflineRecords.length > 0
                      ? `${t("旧版待处理")} (${fmt(legacyOfflineRecords.length)})`
                      : offlinePendingCount > 0
                        ? `${t("离线待传")} (${fmt(offlinePendingCount)})`
                        : t(
                            syncStatus === "synced"
                              ? "云端已同步"
                              : syncStatus === "syncing"
                                ? "正在同步"
                                : syncStatus === "error"
                                  ? "保存受阻"
                                  : "离线模式"
                          )}
                </span>
              </button>
            )}

            {/* Alerts Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={t("提醒")}
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-hairline transition-colors hover:bg-slate-50 hover:text-slate-900"
                >
                  <Bell className="h-4 w-4" />
                  {reminders.length > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
                  )}
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-slate-900">{t("运维提醒")}</span>
                  <span className="tabular-nums text-[11px] text-slate-500">{fmt(reminders.length)}</span>
                </div>
                <div className="thin-scroll max-h-80 divide-y divide-slate-100 overflow-y-auto">
                  {reminders.length === 0 ? (
                    <EmptyState message={t("当前没有提醒")} className="py-6" />
                  ) : (
                    reminders.slice(0, 8).map((item) => (
                      <a
                        key={item.id}
                        href={item.href}
                        onClick={(e) => {
                          e.preventDefault();
                          navigateHref(item.href);
                        }}
                        className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-slate-900">
                            {t(item.label)}
                          </div>
                          <div className="truncate text-xs text-slate-500">{t(item.description)}</div>
                        </div>
                        <Badge tone={item.tone}>{t(item.badge)}</Badge>
                      </a>
                    ))
                  )}
                </div>
                {reminders.length > 8 && (
                  <div className="border-t border-slate-100 p-2 text-center">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={() => setModal({ type: "alerts" })}
                    >
                      {t("全部提醒")}
                    </Button>
                  </div>
                )}
              </PopoverContent>
            </Popover>

            {/* Account Dropdown */}
            {accountName && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("账号")}
                    className="inline-flex h-9 items-center gap-2 rounded-md border border-transparent px-1.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
                      {accountName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="hidden md:inline">{accountName}</span>
                    <ChevronDown className="hidden h-3.5 w-3.5 text-slate-400 md:inline" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <div className="border-b border-slate-100 px-2.5 py-2">
                    <div className="text-[11px] text-slate-500">{t("当前登录")}</div>
                    <div className="text-[13px] font-semibold text-slate-900">
                      {currentUser?.displayName || accountName}
                    </div>
                    {role && <div className="mt-0.5 text-xs text-slate-500">{t(roleLabels[role])}</div>}
                  </div>
                  <DropdownMenuItem onSelect={() => navigate("users")}>
                    <Users className="h-4 w-4 text-slate-400" />
                    {t(role === "admin" ? "账号管理" : "我的账号")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setModal({ type: "change-password" })}>
                    <KeyRound className="h-4 w-4 text-slate-400" />
                    {t("修改密码")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setModal({ type: "demo-info" })}>
                    <Database className="h-4 w-4 text-slate-400" />
                    {t("数据管理")}
                  </DropdownMenuItem>
                  <DropdownMenuItem danger onSelect={() => logout(false)}>
                    <LogOut className="h-4 w-4" />
                    {t("退出登录")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1520px] flex-1 px-4 pb-24 pt-5 focus:outline-none md:pb-10 lg:px-7">
          {children}
        </main>
      </div>

      {/* Narrow-screen bottom navigation */}
      <nav
        aria-label={t("移动导航")}
        className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-white/95 px-1 pb-[max(4px,env(safe-area-inset-bottom))] pt-1 backdrop-blur md:hidden"
      >
        {(
          [
            ["overview", "运营总览", LayoutGrid],
            ["tickets", "工单", ClipboardList],
            ["map", "地图", MapIcon],
            ["sites", "站点", Sun],
            ...(role === "surveyor" ? [["build", "我的勘查", HardHat]] : []),
          ] as [PageName, string, React.FC<{ className?: string }>][]
        ).filter(([id]) => canViewPage(role, id)).map(([id, label, Icon]) => {
          const active = activeNav === id;
          return (
            <a
              key={id}
              href={buildHashUrl(id)}
              onClick={(e) => {
                e.preventDefault();
                navigate(id);
              }}
              className={cn(
                "flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-medium",
                active ? "bg-emerald-50 text-emerald-700" : "text-slate-500"
              )}
            >
              <Icon className="h-4 w-4" />
              <span>{t(label)}</span>
            </a>
          );
        })}
        <button
          type="button"
          onClick={() => setModal({ type: "more-menu" })}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-medium text-slate-500"
        >
          <Menu className="h-4 w-4" />
          <span>{t("更多")}</span>
        </button>
      </nav>
    </div>
  );
};
