import React, { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  ClipboardPen,
  HardHat,
  Map as MapIcon,
  MapPin,
  Package,
  Play,
  Plus,
  Sun,
  UserRoundPlus,
  Warehouse,
  Wrench,
} from "lucide-react";
import { buildStages, d, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { computeMapItems, isOpenTicket, isOverdueTicket, serviceInfo } from "@/lib/geo";
import { buildHashUrl, useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import type { Ticket } from "@/types/ops";
import { SolarMap } from "@/components/map/SolarMap";
import { Badge, PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";

export const OverviewPage: React.FC = () => {
  const { params, navigate, setQuery } = useRouter();
  const { t, fmt, visitDate } = useI18n();
  const { db, isAdmin, reminders, stockAlerts, resolvePersonName, setModal, transitionTicket } = useOps();

  const queueKey = params.queue || "";
  const workId = params.work || "";

  const activeSites = useMemo(
    () => db.sites.filter((site) => site.state === "在管"),
    [db.sites]
  );
  const totalKwp = useMemo(
    () => Math.round(activeSites.reduce((sum, s) => sum + (s.capacity || 0), 0)),
    [activeSites]
  );

  const openTickets = useMemo(() => db.tickets.filter(isOpenTicket), [db.tickets]);
  const overdueTickets = useMemo(() => openTickets.filter(isOverdueTicket), [openTickets]);
  const duePlans = useMemo(
    () => db.plans.filter((plan) => plan.active && plan.date >= today && plan.date <= d(14)),
    [db.plans]
  );

  const queues = useMemo(
    () => [
      {
        key: "",
        label: "今天到期",
        items: openTickets.filter((ticket) => ticket.due === today),
        filterBy: "today",
      },
      { key: "late", label: "已逾期", items: overdueTickets, filterBy: "late" },
      {
        key: "review",
        label: "待验收",
        items: openTickets.filter((ticket) => ticket.status === "review"),
        filterBy: "review",
      },
      {
        key: "new",
        label: "待派单",
        items: openTickets.filter((ticket) => ticket.status === "new"),
        filterBy: "new",
      },
    ],
    [openTickets, overdueTickets]
  );

  const selectedQueue = queues.find((q) => q.key === queueKey) || queues[0];
  const visibleTickets = useMemo(() => {
    const rank: Record<string, number> = { 紧急: 2, 高: 1 };
    return [...selectedQueue.items]
      .sort(
        (a, b) =>
          (rank[b.priority] || 0) - (rank[a.priority] || 0) ||
          (a.due || "9999").localeCompare(b.due || "9999")
      )
      .slice(0, 7);
  }, [selectedQueue]);

  const currentTicket =
    visibleTickets.find((item) => item.id === workId) || visibleTickets[0] || null;
  const currentSite = currentTicket
    ? db.sites.find((s) => s.id === currentTicket.siteId)
    : undefined;

  const chartData = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = d(index - 6);
        const count = db.tickets.filter(
          (ticket) => ticket.status === "done" && ticket.completed === date
        ).length;
        return {
          date,
          label: date.slice(5).replace("-", "/"),
          count,
        };
      }),
    [db.tickets]
  );

  const previewMapItems = useMemo(() => computeMapItems(db, {}), [db]);

  const renderPrimaryAction = (ticket: Ticket) => {
    if (!isAdmin) return null;
    if (ticket.offline) return null;
    switch (ticket.status) {
      case "new":
        return (
          <Button
            variant="primary"
            onClick={() => setModal({ type: "assign", ticketIds: [ticket.id] })}
          >
            <UserRoundPlus className="h-4 w-4" />
            {t("安排派工")}
          </Button>
        );
      case "assigned":
        return (
          <Button variant="primary" onClick={() => transitionTicket(ticket.id, "working")}>
            <Play className="h-4 w-4" />
            {t("开始处理")}
          </Button>
        );
      case "working":
        return (
          <Button variant="primary" onClick={() => setModal({ type: "work", ticketId: ticket.id })}>
            <ClipboardPen className="h-4 w-4" />
            {t("填写现场记录")}
          </Button>
        );
      case "review":
        return (
          <Button
            variant="primary"
            onClick={() => setModal({ type: "review-ticket", ticketId: ticket.id })}
          >
            <Check className="h-4 w-4" />
            {t("验收通过")}
          </Button>
        );
      case "paused":
        return (
          <Button
            variant="primary"
            onClick={() =>
              transitionTicket(ticket.id, ticket.resumeStatus || (ticket.owner ? "assigned" : "new"))
            }
          >
            <Play className="h-4 w-4" />
            {t("恢复处理")}
          </Button>
        );
      default:
        return null;
    }
  };

  const kpis = [
    {
      label: "在管站点",
      value: fmt(activeSites.length),
      sub: t("总装机 {0} kWp", fmt(totalKwp)),
      icon: Sun,
      toneClass: "bg-emerald-50 text-emerald-600",
      onClick: () => navigate("sites", { s: "在管" }),
    },
    {
      label: "当前待办",
      value: fmt(openTickets.length),
      sub: t("其中 {0} 项逾期", fmt(overdueTickets.length)),
      icon: ClipboardList,
      toneClass: overdueTickets.length ? "bg-rose-50 text-rose-600" : "bg-sky-50 text-sky-600",
      onClick: () => navigate("tickets", { s: "open" }),
    },
    {
      label: "近 14 天应巡检",
      value: fmt(duePlans.length),
      sub: t("启用的周期计划"),
      icon: CalendarCheck,
      toneClass: "bg-sky-50 text-sky-600",
      onClick: () => navigate("plans", { due: "soon" }),
    },
    {
      label: "低库存型号",
      value: fmt(stockAlerts.length),
      sub: stockAlerts.length ? t("需补货") : t("充足"),
      icon: Warehouse,
      toneClass: stockAlerts.length ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600",
      onClick: () => navigate("warehouse", { tab: "stock" }),
    },
  ];

  const stageBarBg: Record<string, string> = {
    slate: "bg-slate-400",
    amber: "bg-amber-500",
    sky: "bg-sky-500",
    teal: "bg-teal-500",
    violet: "bg-violet-500",
    emerald: "bg-emerald-600",
  };

  const buildCounts = useMemo(
    () =>
      buildStages.map((st, idx) => ({
        stage: idx,
        label: st.label,
        color: st.color,
        count: db.construction.filter((j) => j.stage === idx).length,
      })),
    [db.construction]
  );
  const totalBuildJobs = db.construction.length || 1;
  const documentedJobs = useMemo(
    () =>
      db.construction.filter(
        (j) =>
          Object.keys(j.survey?.docPhotos || {}).length > 0 ||
          Object.values(j.entries || {}).some((e) => (e.photos || []).length > 0)
      ).length,
    [db.construction]
  );

  const serviceBreakdown = useMemo(() => {
    const defs = [
      { key: "emerald", label: "服务期内", bg: "bg-emerald-600" },
      { key: "amber", label: "90 天内到期", bg: "bg-amber-500" },
      { key: "rose", label: "已到期", bg: "bg-rose-600" },
      { key: "slate", label: "未登记或待生效", bg: "bg-slate-400" },
    ] as const;
    return defs.map((def) => ({
      ...def,
      count: activeSites.filter((s) => serviceInfo(s).shade === def.key).length,
    }));
  }, [activeSites]);
  const totalActiveSites = activeSites.length || 1;

  return (
    <div className="space-y-4">
      <PageHeader
        meta={
          <>
            <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
            <span>{visitDate()}</span>
            <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500">
              ICT
            </span>
          </>
        }
        title={t("运营总览")}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("map", { mode: "tasks" })}>
              <MapIcon className="h-4 w-4 text-slate-500" />
              {t("地图调度")}
            </Button>
            {isAdmin && <Button variant="primary" onClick={() => setModal({ type: "ticket-form" })}>
              <Plus className="h-4 w-4" />
              {t("新建工单")}
            </Button>}
          </>
        }
        className="mb-1"
      />

      {/* 4-Card Compact Telemetry KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={kpi.onClick}
              className="group flex items-start justify-between gap-3 rounded-lg border border-slate-200/90 bg-white p-3.5 text-left shadow-hairline transition-all hover:border-emerald-300 hover:shadow-panel"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500">{t(kpi.label)}</div>
                <div className="tabular-nums mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
                  {kpi.value}
                </div>
                <div className="mt-1 truncate text-[11.5px] text-slate-500">{kpi.sub}</div>
              </div>
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                  kpi.toneClass
                )}
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
            </button>
          );
        })}
      </div>

      {/* Panoramic Lifecycle Overview: Pre-Construction -> 7-Year O&M */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t("勘查与施工全景")}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {t("{0} 户施工建档 · {1} 户已留存现场照片", fmt(db.construction.length), fmt(documentedJobs))}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate("build")}>
              {t("施工管理")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100">
            {buildCounts.map((st) =>
              st.count > 0 ? (
                <div
                  key={st.stage}
                  title={`${t(st.label)}: ${fmt(st.count)}`}
                  className={stageBarBg[st.color] || "bg-slate-400"}
                  style={{ width: `${(st.count / totalBuildJobs) * 100}%` }}
                />
              ) : null
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {buildCounts.map((st) => (
              <button
                key={st.stage}
                type="button"
                onClick={() => navigate("build", { stage: String(st.stage) })}
                className="flex items-center justify-between rounded-md border border-slate-200/80 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-emerald-300 hover:bg-slate-50"
              >
                <span className="flex items-center gap-1.5 truncate text-slate-700">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${stageBarBg[st.color] || "bg-slate-400"}`} />
                  <span className="truncate">{t(st.label)}</span>
                </span>
                <span className="tabular-nums ml-1 font-semibold text-slate-900">
                  {fmt(st.count)}
                </span>
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">{t("7 年运维全景")}</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {t("{0} 个在管站点服务期分布", fmt(activeSites.length))}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate("map", { mode: "service" })}>
              {t("7 年服务期地图")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100">
            {serviceBreakdown.map((item) =>
              item.count > 0 ? (
                <div
                  key={item.key}
                  title={`${t(item.label)}: ${fmt(item.count)}`}
                  className={item.bg}
                  style={{ width: `${(item.count / totalActiveSites) * 100}%` }}
                />
              ) : null
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {serviceBreakdown.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate("map", { mode: "service", term: item.key })}
                className="flex items-center justify-between rounded-md border border-slate-200/80 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-emerald-300 hover:bg-slate-50"
              >
                <span className="flex items-center gap-1.5 truncate text-slate-700">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${item.bg}`} />
                  <span className="truncate">{t(item.label)}</span>
                </span>
                <span className="tabular-nums ml-1 font-semibold text-slate-900">
                  {fmt(item.count)}
                </span>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Primary Split Dispatch Console */}
      <Card className="overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr]">
          {/* Left Queue List */}
          <div className="flex min-w-0 flex-col border-b border-slate-200 lg:border-b-0 lg:border-r">
            <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
              <h2 className="text-sm font-semibold text-slate-900">{t("调度队列")}</h2>
              <button
                type="button"
                onClick={() => navigate("tickets", { s: selectedQueue.filterBy })}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 hover:underline"
              >
                {t("查看该组工单")}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-3">
              {queues.map((q) => {
                const active = q.key === selectedQueue.key;
                return (
                  <button
                    key={q.key || "today"}
                    type="button"
                    onClick={() => setQuery({ queue: q.key, work: "" })}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                      active
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    )}
                  >
                    <span>{t(q.label)}</span>
                    <span
                      className={cn(
                        "tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                        active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {fmt(q.items.length)}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="thin-scroll max-h-[340px] divide-y divide-slate-100 overflow-y-auto">
              {visibleTickets.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                  message={t("这里没有待处理工单")}
                  action={
                    <Button variant="subtle" size="sm" onClick={() => navigate("tickets", { s: "open" })}>
                      {t("查看当前待办")}
                    </Button>
                  }
                />
              ) : (
                visibleTickets.map((ticket) => {
                  const site = db.sites.find((s) => s.id === ticket.siteId);
                  const active = ticket.id === currentTicket?.id;
                  const urgent = ticket.priority === "紧急";
                  return (
                    <button
                      key={ticket.id}
                      type="button"
                      onClick={() => setQuery({ queue: selectedQueue.key, work: ticket.id })}
                      className={cn(
                        "relative flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
                        active ? "bg-emerald-50/60" : "hover:bg-slate-50"
                      )}
                    >
                      {active && (
                        <span className="absolute inset-y-0 left-0 w-[3px] bg-emerald-600" />
                      )}
                      {!active && urgent && (
                        <span className="absolute inset-y-2 left-0 w-[3px] rounded-r bg-rose-500" />
                      )}

                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
                          urgent
                            ? "bg-rose-50 text-rose-600"
                            : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {ticket.type === "定期巡检" ? (
                          <ClipboardCheck className="h-4 w-4" />
                        ) : (
                          <Wrench className="h-4 w-4" />
                        )}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            "block truncate text-[13px] font-medium",
                            active ? "text-emerald-950" : "text-slate-900"
                          )}
                        >
                          {t(ticket.title)}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          <span className="font-mono">{ticket.id}</span> · {t(site?.name || "")}
                        </span>
                      </span>

                      <StatusBadge status={ticket.status} />
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Live Inspector */}
          <div className="flex flex-col bg-slate-50/50 p-5">
            {currentTicket ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-emerald-700">
                    {currentTicket.id}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={currentTicket.status} />
                    <PriorityBadge priority={currentTicket.priority} />
                  </div>
                </div>

                <h3 className="mt-2.5 text-lg font-semibold leading-snug text-slate-900">
                  {t(currentTicket.title)}
                </h3>

                {currentSite && (
                  <a
                    href={buildHashUrl("site", { id: currentSite.id })}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("site", { id: currentSite.id });
                    }}
                    className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-700 hover:text-emerald-700"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{t(currentSite.name)}</span>
                  </a>
                )}

                <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-slate-600">
                  {t(
                    currentTicket.status === "review"
                      ? currentTicket.notes || currentTicket.description
                      : currentTicket.description
                  )}
                </p>

                <dl className="mt-4 grid grid-cols-2 gap-3 border-y border-slate-200/80 py-3">
                  <div>
                    <dt className="text-[11.5px] text-slate-500">{t("执行人")}</dt>
                    <dd className="mt-0.5 text-[13px] font-medium text-slate-900">
                      {t(resolvePersonName(currentTicket.owner) || "待分配")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11.5px] text-slate-500">{t("计划日期")}</dt>
                    <dd className="tabular-nums mt-0.5 text-[13px] font-medium text-slate-900">
                      {currentTicket.due || t("待排期")}
                    </dd>
                  </div>
                </dl>

                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  {renderPrimaryAction(currentTicket)}
                  <Button
                    variant="secondary"
                    onClick={() => navigate("ticket", { id: currentTicket.id })}
                  >
                    {t("工单详情")}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </>
            ) : (
              <EmptyState
                icon={<ClipboardCheck className="h-5 w-5 text-emerald-600" />}
                message={t("当前队列已清空")}
                className="my-auto"
              />
            )}
          </div>
        </div>
      </Card>

      {/* Lower Analytics & Spatial Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader
              title={t("站点分布")}
              actions={
                <button
                  type="button"
                  onClick={() => navigate("map")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                >
                  {t("打开地图")}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              }
            />
            <SolarMap
              items={previewMapItems}
              mode="sites"
              preview
              className="h-[250px] w-full"
            />
            <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-600" />
                {t("普通站点")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                {t("待巡检")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-600" />
                {t("待维修")}
              </span>
            </div>
          </Card>

          <Card>
            <CardHeader title={t("近 7 天完成工单")} />
            <div className="h-[200px] px-3 pb-3 pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="emeraldTrend" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.24} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "#64748B" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "8px",
                      border: "1px solid #E2E8F0",
                      fontSize: "12px",
                      boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
                    }}
                    formatter={(val: number) => [fmt(val), t("完工")]}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#059669"
                    strokeWidth={2}
                    fill="url(#emeraldTrend)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title={t("调度提醒")}
              actions={
                <Button variant="ghost" size="sm" onClick={() => setModal({ type: "alerts" })}>
                  {t("全部提醒")}
                </Button>
              }
            />
            <div className="divide-y divide-slate-100">
              {reminders.length === 0 ? (
                <EmptyState message={t("当前没有提醒")} className="py-6" />
              ) : (
                reminders.slice(0, 4).map((item) => (
                  <a
                    key={item.id}
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(
                        item.href.startsWith("#/ticket?")
                          ? "ticket"
                          : item.href.startsWith("#/site?")
                            ? "site"
                            : item.href.startsWith("#/plans")
                              ? "plans"
                              : "warehouse",
                        item.href.includes("?")
                          ? Object.fromEntries(new URLSearchParams(item.href.split("?")[1]))
                          : {}
                      );
                    }}
                    className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-slate-900">
                        {t(item.label)}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500">
                        {t(item.description)}
                      </div>
                    </div>
                    <Badge tone={item.tone}>{t(item.badge)}</Badge>
                  </a>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t("建设与服务")} />
            <div className="divide-y divide-slate-100">
              {(
                [
                  ["build", {}, "查看施工进度", HardHat],
                  ["warehouse", {}, "当日安装备货", Package],
                  ["map", { mode: "service" }, "运维服务期地图", MapIcon],
                ] as const
              ).map(([targetPage, q, label, Icon]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => navigate(targetPage, q)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2.5 text-[13px] font-medium text-slate-800">
                    <Icon className="h-4 w-4 text-emerald-600" />
                    <span>{t(label)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
