import React from "react";
import { ArrowUpRight, Map as MapIcon } from "lucide-react";
import { dayShift, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { isOpenTicket } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";

export const DispatchPage: React.FC = () => {
  const { params, navigate } = useRouter();
  const { t, fmt } = useI18n();
  const { db, isAdmin, getSite, setModal, staffDirectory, resolvePersonName, matchesPerson } = useOps();

  const start =
    /^\d{4}-\d{2}-\d{2}$/.test(params.start || "") && !isNaN(Date.parse(params.start))
      ? params.start
      : today;
  const dates = Array.from({ length: 7 }, (_, index) => dayShift(start, index));
  const pending = db.tickets.filter((tk) => tk.status === "new");

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("人员调度")}
        subtitle={t("安排待派工单、查看接下来七天的排期和人员负荷。")}
        actions={
          <Button variant="secondary" onClick={() => navigate("map", { mode: "tasks" })}>
            <MapIcon className="h-4 w-4 text-slate-500" />
            {t("地图调度")}
          </Button>
        }
      />

      {/* 7-Day Weekly Board */}
      <Card className="overflow-hidden">
        <CardHeader
          title={t("作业排期")}
          actions={
            <div className="flex flex-wrap gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate("dispatch", { start: dayShift(start, -7) })}
              >
                {t("前一周")}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => navigate("dispatch")}>
                {t("回到今天")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => navigate("dispatch", { start: dayShift(start, 7) })}
              >
                {t("后一周")}
              </Button>
            </div>
          }
        />
        <div className="overflow-x-auto p-3">
          <div className="grid min-w-[880px] grid-cols-7 gap-2">
            {dates.map((date) => {
              const isToday = date === today;
              const items = db.tickets.filter(
                (tk) => tk.due === date && tk.owner && isOpenTicket(tk)
              );
              return (
                <div
                  key={date}
                  className={cn(
                    "min-h-[160px] rounded-lg border p-2.5",
                    isToday ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200 bg-slate-50/70"
                  )}
                >
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                    <span className={cn("tabular-nums", isToday ? "text-emerald-800" : "text-slate-700")}>
                      {date.slice(5).replace("-", "/")}
                    </span>
                    {isToday && (
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] text-white">
                        {t("今日")}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {items.map((tk) => (
                      <button
                        key={tk.id}
                        type="button"
                        onClick={() => navigate("ticket", { id: tk.id })}
                        className="block w-full rounded-md border border-slate-200/90 bg-white p-2 text-left shadow-hairline transition-colors hover:border-emerald-300"
                      >
                        <div className="text-[11px] font-semibold text-emerald-700">
                          {t(resolvePersonName(tk.owner))}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-slate-800">
                          {t(tk.title)}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t("待派工单")}
            actions={
              <button
                type="button"
                onClick={() => navigate("tickets", { s: "new" })}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                {t("批量安排")}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            }
          />
          <div className="divide-y divide-slate-100">
            {pending.length === 0 ? (
              <EmptyState message={t("当前没有待派工单")} className="py-8" />
            ) : (
              pending.map((tk) => (
                <div key={tk.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate("ticket", { id: tk.id })}
                      className="truncate text-left text-[13px] font-medium text-slate-900 hover:text-emerald-700"
                    >
                      {t(tk.title)}
                    </button>
                    <div className="tabular-nums mt-0.5 text-xs text-slate-500">
                      {t(getSite(tk.siteId)?.name || "")} · {tk.due}
                    </div>
                  </div>
                  {isAdmin && <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setModal({ type: "assign", ticketIds: [tk.id] })}
                  >
                    {t("派工")}
                  </Button>}
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title={t("人员负荷")} />
          <div className="divide-y divide-slate-100">
            {staffDirectory.map((member) => {
              const personName = member.name;
              const mine = db.tickets.filter(
                (tk) => matchesPerson(tk.owner, member.id) && isOpenTicket(tk)
              );
              const weekCount = mine.filter((tk) => dates.includes(tk.due)).length;
              const pct = Math.min(100, Math.round((mine.length / 6) * 100));
              const subtitle = member.team ? `${t(member.roleLabel)} · ${t(member.team)}` : t(member.roleLabel);
              return (
                <div key={member.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-slate-900">{t(personName)}</span>
                      <span className="text-xs text-slate-500">
                        {subtitle} · {t("本周 {0} 项", fmt(weekCount))}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${Math.max(6, pct)}%` }}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate("tickets", { owner: member.id, s: "open" })}
                    className="tabular-nums shrink-0 text-xs font-medium text-emerald-700 hover:underline"
                  >
                    {t("{0} 项待办", fmt(mine.length))}
                  </button>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
};
