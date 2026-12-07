import React from "react";
import {
  ArrowLeft,
  CalendarCog,
  Check,
  ClipboardPen,
  MoreHorizontal,
  MapPin,
  Navigation,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Undo2,
  UserRoundPlus,
  XCircle,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { googleNavUrl, isOpenTicket, isOverdueTicket } from "@/lib/geo";
import { buildHashUrl, useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import { Badge, PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { Callout, EmptyState } from "@/components/ui/Feedback";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/Overlay";

export const TicketDetailPage: React.FC = () => {
  const { params, phonePage, navigate } = useRouter();
  const { t } = useI18n();
  const { db, tech, getTicket, getSite, getDraft, setModal, transitionTicket } = useOps();

  const ticket = getTicket(params.id);
  if (!ticket) {
    return (
      <PageHeader
        title={t("工单未找到")}
        actions={
          <Button variant="secondary" onClick={() => navigate("tickets")}>
            {t("返回工单管理")}
          </Button>
        }
      />
    );
  }

  const site = getSite(ticket.siteId);
  const nav = googleNavUrl(site);
  const draft = getDraft(ticket.id);
  const photos = (ticket.photos || []).filter((p) =>
    /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p)
  );

  const stages: { key: string; label: string }[] = [
    { key: "new", label: "登记" },
    { key: "assigned", label: "派工" },
    { key: "working", label: "现场处理" },
    ...(ticket.review ? [{ key: "review", label: "验收" }] : []),
    { key: "done", label: "完工" },
  ];
  const state =
    ticket.status === "paused"
      ? ticket.resumeStatus || (ticket.owner ? "assigned" : "new")
      : ticket.status;
  const currentStepIdx = stages.findIndex((st) => st.key === state);

  const primaryAction = () => {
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
            {t(phonePage ? "现场记录" : "填写现场记录")}
          </Button>
        );
      case "review":
        return phonePage ? null : (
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

  const hasSecondary =
    ["assigned", "paused", "working", "review"].includes(ticket.status) ||
    isOpenTicket(ticket) ||
    !isOpenTicket(ticket);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5 text-xs text-slate-500">
        <a
          href={buildHashUrl("tickets", phonePage ? { owner: tech } : {})}
          onClick={(e) => {
            e.preventDefault();
            navigate("tickets", phonePage ? { owner: tech } : {});
          }}
          className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {t("工单列表")}
        </a>
        <span>/</span>
        <span className="font-mono font-medium text-slate-700">{ticket.id}</span>
      </div>

      <PageHeader
        title={t(ticket.title)}
        subtitle={`${t(ticket.type)} · ${t(ticket.source)}`}
        actions={
          <>
            {hasSecondary && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary">
                    <MoreHorizontal className="h-4 w-4" />
                    {t("更多操作")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {["assigned", "paused", "working"].includes(ticket.status) && (
                    <DropdownMenuItem
                      onSelect={() => setModal({ type: "assign", ticketIds: [ticket.id] })}
                    >
                      <CalendarCog className="h-4 w-4 text-slate-400" />
                      {t("转派 / 改期")}
                    </DropdownMenuItem>
                  )}
                  {ticket.status === "review" && (
                    <DropdownMenuItem
                      onSelect={() =>
                        setModal({ type: "reason", ticketId: ticket.id, target: "working" })
                      }
                    >
                      <Undo2 className="h-4 w-4 text-slate-400" />
                      {t("退回返工")}
                    </DropdownMenuItem>
                  )}
                  {["assigned", "working"].includes(ticket.status) && (
                    <DropdownMenuItem
                      onSelect={() =>
                        setModal({ type: "reason", ticketId: ticket.id, target: "paused" })
                      }
                    >
                      <Pause className="h-4 w-4 text-slate-400" />
                      {t("暂缓")}
                    </DropdownMenuItem>
                  )}
                  {isOpenTicket(ticket) && ticket.status !== "review" && (
                    <DropdownMenuItem
                      danger
                      onSelect={() =>
                        setModal({ type: "reason", ticketId: ticket.id, target: "cancelled" })
                      }
                    >
                      <XCircle className="h-4 w-4" />
                      {t("取消工单")}
                    </DropdownMenuItem>
                  )}
                  {!isOpenTicket(ticket) && (
                    <DropdownMenuItem
                      onSelect={() =>
                        setModal({
                          type: "reason",
                          ticketId: ticket.id,
                          target: ticket.owner ? "assigned" : "new",
                        })
                      }
                    >
                      <RotateCcw className="h-4 w-4 text-slate-400" />
                      {t("重新打开")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {primaryAction()}
          </>
        }
        className="mb-2"
      />

      {/* Horizontal Stepper Bar */}
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-6">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          {isOverdueTicket(ticket) && <Badge tone="rose">{t("已逾期")}</Badge>}
        </div>
        {currentStepIdx >= 0 && (
          <ol className="flex flex-1 items-center gap-2 overflow-x-auto">
            {stages.map((st, idx) => {
              const complete = idx < currentStepIdx;
              const current = idx === currentStepIdx;
              return (
                <li key={st.key} className="flex flex-1 items-center gap-2 last:flex-none">
                  <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                        complete && "border-emerald-300 bg-emerald-50 text-emerald-700",
                        current && "border-4 border-emerald-600 bg-white",
                        !complete && !current && "border-slate-300 bg-white"
                      )}
                    >
                      {complete && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <span className={cn(complete || current ? "text-emerald-800" : "text-slate-500")}>
                      {t(st.label)}
                    </span>
                  </span>
                  {idx < stages.length - 1 && (
                    <span
                      className={cn(
                        "h-px min-w-[12px] flex-1",
                        complete ? "bg-emerald-300" : "bg-slate-200"
                      )}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      {ticket.offline && (
        <Callout tone="warn">{t("现场记录已保存在这台设备，联网后恢复提交。")}</Callout>
      )}
      {draft && <Callout>{t("这台设备有一份现场草稿，可以继续填写。")}</Callout>}
      {ticket.followupNeeded && !db.tickets.some((item) => item.parent === ticket.id) && (
        <Callout tone="warn">{t("该巡检记录了异常，可在现场记录中开关联维修单。")}</Callout>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader title={t("任务信息")} />
            <div className="space-y-4 p-4">
              <p className="whitespace-pre-wrap border-b border-slate-100 pb-3 text-[13.5px] leading-relaxed text-slate-700">
                {t(ticket.description)}
              </p>
              <dl className="grid grid-cols-2 gap-4 text-[13px]">
                <div>
                  <dt className="text-xs text-slate-500">{t("执行人")}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{t(ticket.owner || "待分配")}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("计划日期")}</dt>
                  <dd className="tabular-nums mt-0.5 font-medium text-slate-900">
                    {ticket.due || t("待排期")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("登记日期")}</dt>
                  <dd className="tabular-nums mt-0.5 font-medium text-slate-900">{ticket.created}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("验收要求")}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {t(ticket.review ? "负责人验收" : "现场确认即可")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("关联来源")}</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">
                    {ticket.parent ? (
                      <a
                        href={buildHashUrl("ticket", { id: ticket.parent })}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate("ticket", { id: ticket.parent });
                        }}
                        className="font-mono text-emerald-700 hover:underline"
                      >
                        {ticket.parent}
                      </a>
                    ) : (
                      <span className="font-mono">{ticket.planId || "—"}</span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </Card>

          <Card>
            <CardHeader
              title={t("现场记录")}
              actions={
                ticket.notes &&
                ticket.checks.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setModal({ type: "ticket-form", siteId: ticket.siteId, parentId: ticket.id })
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t("开关联维修单")}
                  </Button>
                )
              }
            />
            <div className="p-4">
              {ticket.notes ? (
                <div className="space-y-3">
                  <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-700">
                    {t(ticket.notes)}
                  </p>
                  {ticket.results && ticket.results.length > 0 && (
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {ticket.results.map((res, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"
                        >
                          <span className="text-slate-700">{t(ticket.checks[idx] || "")}</span>
                          <Badge tone={res === "异常" ? "amber" : res === "正常" ? "emerald" : "slate"}>
                            {t(res)}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                  {photos.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {photos.map((photo, idx) => (
                        <a
                          key={idx}
                          href={photo}
                          download={`现场照片-${idx + 1}.jpg`}
                          className="overflow-hidden rounded-lg border border-slate-200"
                        >
                          <img
                            src={photo}
                            alt={t("现场照片 {0}", idx + 1)}
                            className="h-20 w-24 object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <EmptyState message={t("现场处理结果将在此归档")} className="py-5" />
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title={t("到达站点")} />
            <div className="space-y-3 p-4">
              {site ? (
                <>
                  <a
                    href={buildHashUrl("site", { id: site.id })}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("site", { id: site.id });
                    }}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900 hover:text-emerald-700"
                  >
                    <MapPin className="h-4 w-4 text-emerald-600" />
                    {t(site.name)}
                  </a>
                  <dl className="grid grid-cols-1 gap-2.5 text-[13px]">
                    <div>
                      <dt className="text-xs text-slate-500">{t("区域与地址")}</dt>
                      <dd className="mt-0.5 text-slate-800">{t(site.address || site.region)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">{t("到达说明")}</dt>
                      <dd className="mt-0.5 text-slate-800">{t(site.access) || "—"}</dd>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <dt className="text-xs text-slate-500">{t("联系人")}</dt>
                        <dd className="mt-0.5 text-slate-800">{t(site.contact) || "—"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-500">{t("坐标")}</dt>
                        <dd className="mt-0.5 font-mono text-xs text-slate-700">
                          {site.lat != null && site.lng != null ? `${site.lat}, ${site.lng}` : t("待补坐标")}
                        </dd>
                      </div>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {nav && (
                      <a
                        href={nav}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                        {t("Google 导航")}
                      </a>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigate("map", { near: site.id, mode: "tasks" })}
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      {t("附近待办")}
                    </Button>
                  </div>
                </>
              ) : (
                <EmptyState message={t("未找到站点")} className="py-4" />
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t("操作历史")} />
            <div className="divide-y divide-slate-100 px-4">
              {ticket.log?.length ? (
                ticket.log.map((entry, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                    <span className="text-slate-700">{t(entry.label)}</span>
                    <span className="tabular-nums shrink-0 font-mono text-xs text-slate-400">
                      {entry.at.slice(0, 10)}
                    </span>
                  </div>
                ))
              ) : (
                <EmptyState message={t("暂无记录")} className="py-5" />
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
