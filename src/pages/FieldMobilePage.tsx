import React from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  ClipboardPen,
  HardHat,
  History,
  MapPin,
  Navigation,
  Play,
  Route,
  UserRound,
  Warehouse,
} from "lucide-react";
import { today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { googleNavUrl, isOpenTicket, isOverdueTicket } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps, useStaffOptions } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import type { Ticket } from "@/types/ops";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Callout, EmptyState } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Select";
import { SegmentedTabs } from "@/components/ui/Tabs";

export const FieldMobilePage: React.FC = () => {
  const { params, navigate, setQuery } = useRouter();
  const { t, fmt, visitDate } = useI18n();
  const { db, tech, setTech, currentUser, canRecordFieldWork, matchesPerson, online, getSite, setModal, transitionTicket } = useOps();
  const staffOptions = useStaffOptions();
  const isFieldOnly = currentUser?.role === "field";
  const activePerson = isFieldOnly ? currentUser.username : tech;

  const tab = params.tab || "";

  const mine = isFieldOnly ? db.tickets : db.tickets.filter((tk) => matchesPerson(tk.owner, activePerson));
  const open = mine.filter(isOpenTicket);
  const due = open.filter((tk) => tk.due === today);
  const late = open.filter(isOverdueTicket);
  const history = mine.filter((tk) => !isOpenTicket(tk));
  const todayList = [...late, ...due];

  const list = (tab === "done" ? [...history] : tab === "all" ? [...open] : todayList).sort(
    (a, b) =>
      tab === "done"
        ? (b.completed || b.due).localeCompare(a.completed || a.due)
        : (a.due || "9999").localeCompare(b.due || "9999")
  );

  const nextTask =
    tab === ""
      ? list.find((tk) => !tk.offline && ["assigned", "working", "paused"].includes(tk.status)) ||
        null
      : null;
  const remaining = nextTask ? list.filter((tk) => tk.id !== nextTask.id) : list;

  const renderAction = (tk: Ticket) => {
    if (tk.offline || !canRecordFieldWork) return null;
    switch (tk.status) {
      case "assigned":
        return (
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            onClick={() => transitionTicket(tk.id, "working")}
          >
            <Play className="h-4 w-4" />
            {t("开始处理")}
          </Button>
        );
      case "working":
        return (
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            onClick={() => setModal({ type: "work", ticketId: tk.id })}
          >
            <ClipboardPen className="h-4 w-4" />
            {t("现场记录")}
          </Button>
        );
      case "paused":
        return (
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            onClick={() =>
              transitionTicket(tk.id, tk.resumeStatus || (tk.owner ? "assigned" : "new"))
            }
          >
            <Play className="h-4 w-4" />
            {t("恢复处理")}
          </Button>
        );
      default:
        return (
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={() => navigate("ticket", { id: tk.id })}
          >
            {t("任务详情")}
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        );
    }
  };

  const renderTaskCard = (tk: Ticket, featured = false) => {
    const site = getSite(tk.siteId);
    const nav = googleNavUrl(site);
    const isLate = isOverdueTicket(tk);

    return (
      <Card
        key={tk.id}
        className={cn(
          "p-4",
          featured && "border-emerald-300 shadow-panel",
          isLate && "border-t-2 border-t-rose-500"
        )}
      >
        {featured && (
          <div className="mb-2.5 flex items-center gap-1.5 border-b border-slate-100 pb-2 text-xs font-semibold text-emerald-700">
            {tk.status === "working" ? (
              <ClipboardPen className="h-3.5 w-3.5" />
            ) : (
              <Route className="h-3.5 w-3.5" />
            )}
            <span>{t(tk.status === "working" ? "继续现场作业" : "下一项任务")}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium text-slate-500">{tk.id}</span>
          <div className="flex items-center gap-1.5">
            <StatusBadge status={tk.status} />
            {isLate && <Badge tone="rose">{t("逾期")}</Badge>}
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate("ticket", { id: tk.id })}
          className="mt-2 block text-left text-base font-semibold leading-snug text-slate-900 hover:text-emerald-700"
        >
          {t(tk.title)}
        </button>

        {site && (
          <div className="mt-2 flex items-start gap-1.5 text-[13px] text-slate-600">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span>{t(site.name)}</span>
          </div>
        )}

        <div className="tabular-nums mt-1 flex items-center gap-1.5 text-[13px] text-slate-500">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span>{tk.due || t("待排期")}</span>
        </div>

        {site?.access && featured && (
          <p className="mt-2 rounded-md bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
            {t(site.access)}
          </p>
        )}

        <div className="mt-3.5 flex gap-2">
          {renderAction(tk)}
          {nav && (
            <a
              href={nav}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-hairline hover:bg-slate-50"
            >
              <Navigation className="h-4 w-4 text-emerald-600" />
              <span>{t("Google 导航")}</span>
            </a>
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <CalendarDays className="h-3.5 w-3.5" />
            <span>{visitDate()}</span>
          </div>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900">
            {t("我的任务")}
          </h1>
        </div>

        {isFieldOnly ? (
          <div className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-hairline">
            <UserRound className="h-3.5 w-3.5 text-emerald-600" />
            <span>{currentUser?.displayName}</span>
          </div>
        ) : (
          <Select
            value={tech}
            onValueChange={setTech}
            ariaLabel={t("切换现场人员")}
            prefixIcon={<UserRound className="h-3.5 w-3.5 text-slate-500" />}
            triggerClassName="h-9 min-w-[100px]"
            options={staffOptions}
          />
        )}
      </div>

      {!online && (
        <Callout tone="warn">
          {t("当前离线，可继续填写已加载的任务。照片与记录暂存在本机。")}
        </Callout>
      )}

      {nextTask && renderTaskCard(nextTask, true)}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <h2 className="text-sm font-semibold text-slate-900">{t("作业安排")}</h2>
        <div className="flex items-center gap-3">
          {!isFieldOnly && <button
            type="button"
            onClick={() => navigate("warehouse")}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
          >
            <Warehouse className="h-3.5 w-3.5" />
            {t("仓库管理")}
          </button>}
          <button
            type="button"
            onClick={() => navigate("build")}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
          >
            <HardHat className="h-3.5 w-3.5" />
            {t("施工任务")}
          </button>
        </div>
      </div>

      <SegmentedTabs
        className="w-full"
        activeKey={tab}
        onChange={(key) => setQuery({ tab: key })}
        items={[
          { key: "", label: t("今日及逾期"), count: todayList.length },
          { key: "all", label: t("全部待办"), count: open.length },
          { key: "done", label: t("作业历史"), count: history.length },
        ]}
      />

      {remaining.length > 0 ? (
        <div className="space-y-3">{remaining.map((tk) => renderTaskCard(tk, false))}</div>
      ) : nextTask ? (
        <Card className="p-4 text-center">
          <p className="text-xs text-slate-500">
            {t("今日仅此 1 项待办，已在上方聚焦展示。")}
          </p>
          <div className="mt-3 flex justify-center gap-2">
            <Button
              variant="subtle"
              size="sm"
              onClick={() => setQuery({ tab: "all" })}
            >
              {t("查看全部待办")} ({fmt(open.length)})
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate("build")}>
              <HardHat className="h-3.5 w-3.5" />
              {t("施工任务")}
            </Button>
          </div>
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon={
              tab === "done" ? (
                <History className="h-5 w-5" />
              ) : (
                <CalendarCheck className="h-5 w-5 text-emerald-600" />
              )
            }
            message={t(
              tab === "done"
                ? "暂无作业历史"
                : tab === "all"
                  ? "你当前没有待办任务"
                  : "今天没有待处理或逾期任务"
            )}
            action={
              !tab ? (
                <Button variant="subtle" size="sm" onClick={() => setQuery({ tab: "all" })}>
                  {t("查看全部待办")}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}
    </div>
  );
};
