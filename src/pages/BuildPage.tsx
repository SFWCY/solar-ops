import React, { useMemo } from "react";
import { Camera, ChevronRight, Map as MapIcon, Plus } from "lucide-react";
import { buildStages } from "@/data/seed";
import { useI18n } from "@/i18n";
import { collectJobPhotoCount } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import type { BadgeTone } from "@/types/ops";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { SearchInput } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

const stageBarColors: Record<BadgeTone, string> = {
  slate: "bg-slate-400",
  sky: "bg-sky-500",
  teal: "bg-teal-500",
  violet: "bg-violet-500",
  amber: "bg-amber-500",
  emerald: "bg-emerald-600",
  rose: "bg-rose-500",
};

export const BuildPage: React.FC = () => {
  const { params, phonePage, navigate, setQuery } = useRouter();
  const { t, fmt } = useI18n();
  const { db, getSite, setModal, availableTeams, currentUser, canEditSurvey } = useOps();

  const { q = "", phase = "", team = "", view = "" } = params;

  const pending = useMemo(
    () => db.construction.filter((job) => !job.handoff),
    [db.construction]
  );

  const jobs = useMemo(() => {
    const query = q.trim().toLowerCase();
    return db.construction.filter((job) => {
      const site = getSite(job.siteId);
      return (
        (phase === "" || String(job.stage) === phase) &&
        (!team || job.team === team) &&
        (view !== "handoff" || (job.stage === 5 && !job.handoff)) &&
        (!query ||
          [site?.name, site?.region, job.siteId].some((val) =>
            [val, t(val || "")].some((txt) => String(txt || "").toLowerCase().includes(query))
          ))
      );
    });
  }, [db.construction, phase, team, view, q, getSite, t]);

  const totalByTeam = Math.max(
    1,
    db.construction.filter((job) => !team || job.team === team).length
  );

  if (currentUser?.role === "surveyor") {
    const search = q.trim().toLowerCase();
    const surveys = db.construction.filter((job) => {
      const site = getSite(job.siteId);
      return [job.siteId, site?.name, site?.contact, site?.region]
        .some((value) => value?.toLowerCase().includes(search));
    });
    return (
      <div className="space-y-4">
        <PageHeader
          title={t("我的勘查")}
          subtitle={t("查看和补充指派给你的住户勘查资料。")}
          actions={
            <Button variant="primary" onClick={() => setModal({ type: "build-survey" })}>
              <Plus className="h-4 w-4" />
              {t("新增勘查")}
            </Button>
          }
        />
        <SearchInput value={q} onChange={(event) => setQuery({ q: event.target.value })} placeholder={t("搜索住户或站点")} />
        <Card>
          {surveys.length === 0 ? (
            <EmptyState message={t("暂无匹配的勘查记录")} />
          ) : (
            <ul className="divide-y divide-slate-100">
              {surveys.map((job) => {
                const site = getSite(job.siteId);
                return (
                  <li key={job.siteId}>
                    <button
                      type="button"
                      onClick={() => navigate("buildjob", { id: job.siteId })}
                      className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900">{site?.name || job.siteId}</div>
                        <div className="mt-1 truncate text-xs text-slate-500">
                          {[site?.contact, site?.region, job.survey.date].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <Badge tone={job.surveyLocked ? "slate" : "emerald"}>
                        {t(job.surveyLocked ? "已锁定" : job.survey.date ? "可编辑" : "待勘查")}
                      </Badge>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("勘查与施工")}
        subtitle={t(
          "共 {0} 户 · 当前待移交 {1} 户 · 并网通过待移交 {2} 户",
          fmt(db.construction.length),
          fmt(pending.length),
          fmt(pending.filter((job) => job.stage === 5).length)
        )}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("map", { mode: "build" })}>
              <MapIcon className="h-4 w-4 text-slate-500" />
              {t("施工地图")}
            </Button>
            {canEditSurvey && (
              <Button variant="primary" onClick={() => setModal({ type: "build-survey" })}>
                <Plus className="h-4 w-4" />
                {t("新增勘查")}
              </Button>
            )}
          </>
        }
      />

      {/* 6-Stage Funnel Strip */}
      <div
        aria-label={t("各施工阶段户数")}
        className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6"
      >
        {buildStages.map((stage, index) => {
          const count = db.construction.filter(
            (job) => job.stage === index && (!team || job.team === team)
          ).length;
          const pct = Math.round((count / totalByTeam) * 100);
          const chosen = phase === String(index);
          return (
            <button
              key={stage.label}
              type="button"
              onClick={() => setQuery({ phase: chosen ? "" : String(index) })}
              className={cn(
                "flex flex-col justify-between overflow-hidden rounded-lg border bg-white p-3 text-left shadow-hairline transition-all hover:border-emerald-300",
                chosen ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-slate-200/90"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="line-clamp-2 text-xs font-medium leading-snug text-slate-600">
                  {t(stage.label)}
                </span>
                <span
                  className={cn(
                    "mt-0.5 h-2 w-2 shrink-0 rounded-full",
                    stageBarColors[stage.color]
                  )}
                />
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="tabular-nums text-2xl font-semibold tracking-tight text-slate-900">
                  {fmt(count)}
                </span>
                <span className="tabular-nums text-[11px] font-medium text-slate-400">
                  {pct}%
                </span>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={cn("h-full rounded-full", stageBarColors[stage.color])}
                  style={{ width: `${Math.max(4, pct)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>

      {/* Team Summary Strip */}
      {!phonePage && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {availableTeams.map((tm) => {
            const teamJobs = db.construction.filter((j) => j.team === tm);
            const activeTeam = team === tm;
            const readyHandoff = teamJobs.filter((j) => j.stage === 5 && !j.handoff).length;
            return (
              <button
                key={tm}
                type="button"
                onClick={() => setQuery({ team: activeTeam ? "" : tm })}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-lg border bg-white px-3.5 py-2.5 text-left shadow-hairline transition-colors hover:border-emerald-300",
                  activeTeam ? "border-emerald-500 bg-emerald-50/40" : "border-slate-200/90"
                )}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-slate-900">{t(tm)}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {t("{0} 户", fmt(teamJobs.length))}
                    {readyHandoff > 0 ? ` · ${t("并网通过待移交")} ${fmt(readyHandoff)}` : ""}
                  </div>
                </div>
                <Badge tone={activeTeam ? "emerald" : "slate"}>
                  {t(activeTeam ? "启用" : "按阶段筛选")}
                </Badge>
              </button>
            );
          })}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3.5">
          <SearchInput
            value={q}
            onChange={(e) => setQuery({ q: e.target.value })}
            placeholder={t("搜索住户、站点编号或区域")}
            className="min-w-[200px] flex-1"
          />
          <Select
            value={team}
            onValueChange={(v) => setQuery({ team: v })}
            ariaLabel={t("安装大队")}
            options={[
              { value: "", label: t("所有安装大队") },
              ...availableTeams.map((tm) => ({ value: tm, label: t(tm) })),
            ]}
          />
          <Select
            value={phase}
            onValueChange={(v) => setQuery({ phase: v })}
            ariaLabel={t("施工阶段")}
            options={[
              { value: "", label: t("所有施工阶段") },
              ...buildStages.map((st, idx) => ({ value: String(idx), label: t(st.label) })),
            ]}
          />
          <Select
            value={view}
            onValueChange={(v) => setQuery({ view: v })}
            ariaLabel={t("移交状态")}
            options={[
              { value: "", label: t("全部移交状态") },
              { value: "handoff", label: t("并网通过待移交") },
            ]}
          />
        </div>

        {jobs.length === 0 ? (
          <EmptyState message={t("当前条件下没有住户记录")} />
        ) : phonePage ? (
          <div className="divide-y divide-slate-100">
            {jobs.map((job) => {
              const site = getSite(job.siteId);
              if (!site) return null;
              const stage = buildStages[job.stage];
              const photoCount = collectJobPhotoCount(job);
              return (
                <button
                  key={job.siteId}
                  type="button"
                  onClick={() => navigate("buildjob", { id: job.siteId })}
                  className="flex w-full items-start justify-between gap-3 p-3.5 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold text-slate-900">
                      {t(site.name)}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{site.id}</span> · {t(job.team || "待安排")}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={stage?.color || "slate"}>{t(stage?.label || "未登记建设")}</Badge>
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Camera className="h-3 w-3" />
                        {t("{0} 张照片", fmt(photoCount))}
                      </span>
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
                  <th className="px-4 py-2.5">{t("住户 / 站点")}</th>
                  <th className="px-4 py-2.5">{t("当前阶段")}</th>
                  <th className="px-4 py-2.5">{t("工序进度")}</th>
                  <th className="px-4 py-2.5">{t("现场留档照片")}</th>
                  <th className="px-4 py-2.5">{t("安装大队")}</th>
                  <th className="px-4 py-2.5">{t("计划安装日")}</th>
                  <th className="px-4 py-2.5">{t("移交运维")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job) => {
                  const site = getSite(job.siteId);
                  if (!site) return null;
                  const stage = buildStages[job.stage];
                  const photoCount = collectJobPhotoCount(job);
                  const stepPct = Math.round(((job.stage + 1) / buildStages.length) * 100);
                  return (
                    <tr
                      key={job.siteId}
                      onClick={() => navigate("buildjob", { id: job.siteId })}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{t(site.name)}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          <span className="font-mono">{site.id}</span> · {t(site.region)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={stage?.color || "slate"}>{t(stage?.label || "未登记建设")}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={cn("h-full rounded-full", stageBarColors[stage?.color || "slate"])}
                              style={{ width: `${stepPct}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-xs text-slate-500">
                            {job.stage + 1}/{buildStages.length}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                          <Camera className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="tabular-nums">{t("{0} 张照片", fmt(photoCount))}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{t(job.team || "待安排")}</td>
                      <td className="tabular-nums px-4 py-3 text-slate-700">
                        {job.installDate || t("未排期")}
                      </td>
                      <td className="px-4 py-3">
                        {job.handoff ? (
                          <div className="flex items-center gap-2">
                            <Badge tone="emerald">{t("已移交")}</Badge>
                            <span className="tabular-nums text-xs text-slate-500">
                              {job.handoff.date}
                            </span>
                          </div>
                        ) : (
                          <Badge tone="slate">{t("待移交")}</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
