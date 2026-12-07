import React, { useMemo, useState } from "react";
import {
  ArrowUpDown,
  ClipboardCheck,
  Eye,
  Plus,
  UserRoundPlus,
  Wrench,
  X,
} from "lucide-react";
import { statusLabels, ticketTypes, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { isOpenTicket, isOverdueTicket } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps, useStaffOptions } from "@/store/ops-store";
import { Badge, PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { Checkbox } from "@/components/ui/Checkbox";
import { EmptyState } from "@/components/ui/Feedback";
import { SearchInput } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { PillTabs } from "@/components/ui/Tabs";

export const TicketsPage: React.FC = () => {
  const { params, phonePage, navigate, setQuery } = useRouter();
  const { t, fmt } = useI18n();
  const {
    db,
    isAdmin,
    resolvePersonName,
    matchesPerson,
    getSite,
    setModal,
    bulkSelection,
    toggleBulkTicket,
    clearBulkSelection,
  } = useOps();
  const staffOptions = useStaffOptions();

  const { s = "", t: typeFilter = "", q = "", owner = "", site = "" } = params;
  const [sortBy, setSortBy] = useState<"default" | "due" | "priority">("default");

  const statusChips = useMemo(
    () => [
      { key: "", label: t("全部状态"), count: db.tickets.length },
      { key: "open", label: t("当前待办"), count: db.tickets.filter(isOpenTicket).length },
      {
        key: "today",
        label: t("今天到期"),
        count: db.tickets.filter((tk) => isOpenTicket(tk) && tk.due === today).length,
      },
      { key: "late", label: t("已逾期"), count: db.tickets.filter(isOverdueTicket).length },
      {
        key: "new",
        label: t("待派单"),
        count: db.tickets.filter((tk) => tk.status === "new").length,
      },
      {
        key: "review",
        label: t("待验收"),
        count: db.tickets.filter((tk) => tk.status === "review").length,
      },
    ],
    [db.tickets, t]
  );

  const matching = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = db.tickets.filter((ticket) => {
      const statusMatch =
        !s ||
        (s === "open"
          ? isOpenTicket(ticket)
          : s === "late"
            ? isOverdueTicket(ticket)
            : s === "today"
              ? isOpenTicket(ticket) && ticket.due === today
              : ticket.status === s);
      const typeMatch = !typeFilter || ticket.type === typeFilter;
      const ownerMatch = !owner || matchesPerson(ticket.owner, owner);
      const siteMatch = !site || ticket.siteId === site;
      const siteName = getSite(ticket.siteId)?.name || "";
      const queryMatch =
        !query ||
        [ticket.title, ticket.id, siteName].some((val) =>
          [val, t(val)].some((txt) => String(txt || "").toLowerCase().includes(query))
        );
      return statusMatch && typeMatch && ownerMatch && siteMatch && queryMatch;
    });

    if (sortBy === "due") {
      return [...list].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    }
    if (sortBy === "priority") {
      const rank: Record<string, number> = { 紧急: 3, 高: 2, 普通: 1 };
      return [...list].sort((a, b) => (rank[b.priority] || 0) - (rank[a.priority] || 0));
    }
    return list;
  }, [db.tickets, s, typeFilter, owner, site, q, sortBy, getSite, t]);

  const hasFilters = Boolean(q || s || typeFilter || owner || site);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("工单管理")}
        subtitle={
          site
            ? t("关联站点 · {0}", t(getSite(site)?.name || site))
            : phonePage
              ? undefined
              : t("记录报修、安排上门、跟踪现场处理与验收。")
        }
        actions={
          <Button variant="primary" onClick={() => setModal({ type: "ticket-form", siteId: site })}>
            <Plus className="h-4 w-4" />
            {t("新建工单")}
          </Button>
        }
      />

      {!phonePage && (
        <PillTabs
          items={statusChips}
          activeKey={s}
          onChange={(key) => setQuery({ s: key })}
        />
      )}

      <Card className="overflow-hidden">
        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3.5">
          <SearchInput
            value={q}
            onChange={(e) => setQuery({ q: e.target.value })}
            placeholder={t("搜索工单编号、标题或站点")}
            className="min-w-[200px] flex-1"
          />

          <Select
            value={s}
            onValueChange={(v) => setQuery({ s: v })}
            ariaLabel={t("筛选工单状态")}
            options={[
              { value: "", label: t("全部状态") },
              { value: "open", label: t("当前待办") },
              { value: "today", label: t("今天到期") },
              { value: "late", label: t("已逾期") },
              ...Object.entries(statusLabels).map(([k, label]) => ({
                value: k,
                label: t(label),
              })),
            ]}
          />

          <Select
            value={typeFilter}
            onValueChange={(v) => setQuery({ t: v })}
            ariaLabel={t("筛选任务类型")}
            options={[
              { value: "", label: t("全部类型") },
              ...ticketTypes.map((tp) => ({ value: tp, label: t(tp) })),
            ]}
          />

          <Select
            value={owner}
            onValueChange={(v) => setQuery({ owner: v })}
            ariaLabel={t("筛选执行人")}
            options={[
              { value: "", label: t("全部执行人") },
              ...staffOptions,
            ]}
          />

          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("tickets")}
              className="text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
              {t("清除筛选")}
            </Button>
          )}
        </div>

        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-4 py-2 text-xs text-slate-500">
          <span className="tabular-nums">{t("共 {0} 张工单", fmt(matching.length))}</span>
          {!phonePage && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSortBy((prev) =>
                    prev === "default" ? "due" : prev === "due" ? "priority" : "default"
                  )
                }
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-emerald-700"
              >
                <ArrowUpDown className="h-3 w-3" />
                {sortBy === "due"
                  ? t("计划日期")
                  : sortBy === "priority"
                    ? t("优先级")
                    : t("排序")}
              </button>
            </div>
          )}
        </div>

        {matching.length === 0 ? (
          <EmptyState message={t("没有符合筛选条件的工单")} />
        ) : phonePage ? (
          <div className="divide-y divide-slate-100">
            {matching.map((ticket) => {
              const targetSite = getSite(ticket.siteId);
              const late = isOverdueTicket(ticket);
              return (
                <button
                  key={ticket.id}
                  type="button"
                  onClick={() => navigate("ticket", { id: ticket.id })}
                  className="flex w-full items-start gap-3 p-3.5 text-left transition-colors hover:bg-slate-50"
                >
                  <span
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${
                      late ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {ticket.type === "定期巡检" ? (
                      <ClipboardCheck className="h-4 w-4" />
                    ) : (
                      <Wrench className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-slate-900">
                      {t(ticket.title)}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-500">
                      <span className="font-mono">{ticket.id}</span> · {t(targetSite?.name || "")} ·{" "}
                      {ticket.due || t("待排期")}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <StatusBadge status={ticket.status} />
                      {late && <Badge tone="rose">{t("逾期")}</Badge>}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  {isAdmin && <th className="w-10 px-4 py-2.5">{t("选择")}</th>}
                  <th className="px-4 py-2.5">{t("任务 / 站点")}</th>
                  <th className="px-4 py-2.5">{t("类型")}</th>
                  <th className="px-4 py-2.5">{t("优先级")}</th>
                  <th className="px-4 py-2.5">{t("状态")}</th>
                  <th className="px-4 py-2.5">{t("计划日期")}</th>
                  <th className="px-4 py-2.5">{t("执行人")}</th>
                  <th className="px-4 py-2.5 text-right">{t("操作")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {matching.map((ticket) => {
                  const targetSite = getSite(ticket.siteId);
                  const canSelect = ["new", "assigned"].includes(ticket.status);
                  const late = isOverdueTicket(ticket);
                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => setModal({ type: "ticket-drawer", ticketId: ticket.id })}
                      className="cursor-pointer transition-colors hover:bg-slate-50/90"
                    >
                      {isAdmin && <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        {canSelect && (
                          <Checkbox
                            checked={bulkSelection.has(ticket.id)}
                            onCheckedChange={(checked) => toggleBulkTicket(ticket.id, checked)}
                            ariaLabel={`${t("选择")} ${ticket.id}`}
                          />
                        )}
                      </td>}
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{t(ticket.title)}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          <span className="font-mono">{ticket.id}</span> · {t(targetSite?.name || "")}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{t(ticket.type)}</td>
                      <td className="px-4 py-3">
                        <PriorityBadge priority={ticket.priority} />
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={ticket.status} />
                      </td>
                      <td className="tabular-nums px-4 py-3 text-slate-700">
                        <span>{ticket.due || t("未排期")}</span>
                        {late && (
                          <Badge tone="rose" className="ml-2">
                            {t("逾期")}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {t(resolvePersonName(ticket.owner) || "待分配")}
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {isAdmin && ["new", "assigned", "paused"].includes(ticket.status) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setModal({ type: "assign", ticketIds: [ticket.id] })}
                            >
                              <UserRoundPlus className="h-3.5 w-3.5" />
                              {t("派工")}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => navigate("ticket", { id: ticket.id })}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {t("详情")}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Floating Bulk Action Bar */}
      {!phonePage && bulkSelection.size > 0 && (
        <div className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-slate-800 bg-slate-900 px-4 py-2 text-[13px] text-white shadow-float">
          <span className="tabular-nums font-medium">
            {t("已选 {0} 张工单", fmt(bulkSelection.size))}
          </span>
          <Button
            variant="primary"
            size="sm"
            className="h-7 rounded-full"
            onClick={() => setModal({ type: "assign", ticketIds: [...bulkSelection] })}
          >
            {t("批量派工")}
          </Button>
          <button
            type="button"
            onClick={clearBulkSelection}
            className="text-xs text-slate-300 hover:text-white"
          >
            {t("取消选择")}
          </button>
        </div>
      )}
    </div>
  );
};
