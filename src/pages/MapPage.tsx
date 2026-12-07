import React, { useMemo } from "react";
import { ArrowUpRight, LocateFixed, Navigation, X } from "lucide-react";
import { buildStages } from "@/data/seed";
import { useI18n } from "@/i18n";
import {
  computeMapItems,
  formatRemainingTerm,
  googleNavUrl,
  isOpenTicket,
  nearbyOrigin,
  serviceInfo,
} from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import { SolarMap } from "@/components/map/SolarMap";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Select";
import { SegmentedTabs } from "@/components/ui/Tabs";

export const MapPage: React.FC = () => {
  const { params, phonePage, navigate, setQuery } = useRouter();
  const { t, fmt } = useI18n();
  const { db, getBuild, showToast } = useOps();

  const {
    mode = "sites",
    k = "",
    near = "",
    lat = "",
    lng = "",
    radius = "10",
    when = "30",
    focus = "",
    phase = "",
    term = "",
  } = params;

  const building = mode === "build";
  const service = mode === "service";
  const origin = useMemo(
    () => (building || service ? null : nearbyOrigin(db, { near, lat, lng })),
    [building, service, db, near, lat, lng]
  );
  const results = useMemo(
    () => computeMapItems(db, { mode, k, near, lat, lng, radius, when, phase, term }),
    [db, mode, k, near, lat, lng, radius, when, phase, term]
  );
  const selectedSite =
    results.find((item) => item.site.id === focus)?.site ||
    (near ? results.find((item) => item.site.id === near)?.site : undefined);

  const visibleList = useMemo(
    () =>
      results
        .filter(
          (item) =>
            mode !== "sites" ||
            k ||
            origin ||
            item.site.equipment.length > 0 ||
            item.tasks.length > 0
        )
        .sort((a, b) =>
          service && !term
            ? Number(Boolean(b.site.service)) - Number(Boolean(a.site.service))
            : 0
        )
        .slice(0, 18),
    [results, mode, k, origin, service, term]
  );

  const handleLocateNear = () => {
    if (!navigator.geolocation) {
      showToast("当前浏览器不支持定位。");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        navigate("map", {
          mode: "tasks",
          lat: coords.latitude.toFixed(5),
          lng: coords.longitude.toFixed(5),
        });
      },
      () => showToast("无法获取当前位置。可以手动输入坐标或从站点发起附近查询。"),
      { timeout: 11000, maximumAge: 60000 }
    );
  };

  const legends = building
    ? buildStages.map((s) => ({ tone: s.color, label: s.label }))
    : service
      ? [
          { tone: "emerald", label: "服务期内" },
          { tone: "amber", label: "90 天内到期" },
          { tone: "rose", label: "已到期" },
          { tone: "slate", label: "未登记或待生效" },
        ]
      : [
          { tone: "emerald", label: "普通站点" },
          { tone: "amber", label: "待巡检" },
          { tone: "rose", label: "待维修" },
        ];

  const toneDot: Record<string, string> = {
    emerald: "bg-emerald-600",
    sky: "bg-sky-600",
    amber: "bg-amber-500",
    rose: "bg-rose-600",
    violet: "bg-violet-600",
    teal: "bg-teal-600",
    slate: "bg-slate-400",
  };

  const baseResults = useMemo(
    () => computeMapItems(db, { mode, k: "", near, lat, lng, radius, when, phase: "", term: "" }),
    [db, mode, near, lat, lng, radius, when]
  );

  const statusChips = useMemo(() => {
    if (building) {
      return buildStages.map((st, idx) => {
        const count = baseResults.filter((item) => getBuild(item.site.id)?.stage === idx).length;
        return {
          key: String(idx),
          label: st.label,
          tone: st.color,
          count,
          active: phase === String(idx),
          onClick: () => setQuery({ phase: phase === String(idx) ? "" : String(idx) }),
        };
      });
    }
    if (service) {
      const defs = [
        { key: "emerald", label: "服务期内", tone: "emerald" },
        { key: "amber", label: "90 天内到期", tone: "amber" },
        { key: "rose", label: "已到期", tone: "rose" },
        { key: "slate", label: "未登记或待生效", tone: "slate" },
      ] as const;
      return defs.map((d) => ({
        key: d.key,
        label: d.label,
        tone: d.tone,
        count: baseResults.filter((item) => serviceInfo(item.site).shade === d.key).length,
        active: term === d.key,
        onClick: () => setQuery({ term: term === d.key ? "" : d.key }),
      }));
    }
    return [
      {
        key: "all",
        label: "全部",
        tone: "emerald",
        count: baseResults.length,
        active: !k,
        onClick: () => setQuery({ k: "" }),
      },
      {
        key: "inspect",
        label: "待巡检",
        tone: "amber",
        count: baseResults.filter((item) =>
          item.tasks.some((tk) => ["定期巡检", "专项检查", "组件清洗"].includes(tk.type))
        ).length,
        active: k === "inspect",
        onClick: () => setQuery({ k: k === "inspect" ? "" : "inspect" }),
      },
      {
        key: "repair",
        label: "待维修",
        tone: "rose",
        count: baseResults.filter((item) =>
          item.tasks.some((tk) => ["故障维修", "设备更换"].includes(tk.type))
        ).length,
        active: k === "repair",
        onClick: () => setQuery({ k: k === "repair" ? "" : "repair" }),
      },
    ];
  }, [building, service, baseResults, getBuild, phase, term, k, setQuery]);
  const selectedNav = googleNavUrl(selectedSite);
  const selectedBuild = selectedSite ? getBuild(selectedSite.id) : undefined;
  const selectedService = selectedSite ? serviceInfo(selectedSite) : null;
  const selectedOpenTickets = selectedSite
    ? db.tickets.filter((tk) => tk.siteId === selectedSite.id && isOpenTicket(tk))
    : [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("运维地图")}
        subtitle={
          phonePage
            ? undefined
            : t("查看施工进度、服务期限和运维任务，点击站点可打开 Google Maps 导航。")
        }
        actions={
          <Button variant="secondary" onClick={handleLocateNear}>
            <LocateFixed className="h-4 w-4 text-emerald-600" />
            {t("用我的位置找附近")}
          </Button>
        }
        className="mb-1"
      />

      {/* Status Distribution Summary Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {statusChips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={chip.onClick}
            className={cn(
              "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              chip.active
                ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
            )}
          >
            <span className={`h-2 w-2 rounded-full ${toneDot[chip.tone] || "bg-slate-400"}`} />
            <span>{t(chip.label)}</span>
            <span className="tabular-nums font-semibold text-slate-900">{fmt(chip.count)}</span>
          </button>
        ))}
      </div>

      {/* Full-Height Split Map Workbench */}
      <div
        className={cn(
          "grid gap-4",
          phonePage ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px]"
        )}
      >
        <Card className="relative flex flex-col overflow-hidden">
          {/* Frosted Top Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/95 p-3 backdrop-blur">
            <SegmentedTabs
              activeKey={mode}
              onChange={(m) => setQuery({ mode: m })}
              items={[
                { key: "sites", label: t("站点地图") },
                { key: "tasks", label: t("任务地图") },
                { key: "build", label: t("施工阶段地图") },
                { key: "service", label: t("7 年服务期地图") },
              ]}
            />

            {building ? (
              <Select
                value={phase}
                onValueChange={(v) => setQuery({ phase: v })}
                ariaLabel={t("施工阶段")}
                options={[
                  { value: "", label: t("所有阶段") },
                  ...buildStages.map((s, idx) => ({ value: String(idx), label: t(s.label) })),
                ]}
              />
            ) : service ? (
              <Select
                value={term}
                onValueChange={(v) => setQuery({ term: v })}
                ariaLabel={t("服务期状态")}
                triggerClassName="min-w-[152px]"
                options={[
                  { value: "", label: t("全部服务期状态") },
                  { value: "emerald", label: t("服务期内") },
                  { value: "amber", label: t("90 天内到期") },
                  { value: "rose", label: t("已到期") },
                  { value: "slate", label: t("未登记或待生效") },
                ]}
              />
            ) : (
              <>
                <Select
                  value={k}
                  onValueChange={(v) => setQuery({ k: v })}
                  ariaLabel={t("任务类型")}
                  options={[
                    { value: "", label: t("所有任务") },
                    { value: "inspect", label: t("待巡检") },
                    { value: "repair", label: t("待维修") },
                  ]}
                />
                {(mode === "tasks" || origin || k) && (
                  <Select
                    value={when}
                    onValueChange={(v) => setQuery({ when: v })}
                    ariaLabel={t("任务时间")}
                    options={[
                      { value: "30", label: t("未来 30 天及逾期") },
                      { value: "0", label: t("今天及逾期") },
                      { value: "7", label: t("未来 7 天及逾期") },
                    ]}
                  />
                )}
              </>
            )}

            {origin && (
              <>
                <Select
                  value={radius}
                  onValueChange={(v) => setQuery({ radius: v })}
                  ariaLabel={t("搜索半径")}
                  options={["5", "10", "30"].map((r) => ({
                    value: r,
                    label: t("{0} 公里内", r),
                  }))}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate("map", { mode, k, when })}
                >
                  <X className="h-3.5 w-3.5" />
                  {t("清除附近筛选")}
                </Button>
              </>
            )}
          </div>

          <SolarMap
            items={results}
            mode={mode}
            focusId={selectedSite?.id || ""}
            origin={origin}
            radiusKm={Number(radius) || 10}
            onSelectSite={(id) => setQuery({ focus: id })}
            className={phonePage ? "h-[360px] w-full" : "h-[calc(100vh-285px)] min-h-[480px] w-full"}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-4 py-2.5 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-3.5">
              {legends.map((item) => (
                <span key={item.label} className="inline-flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${toneDot[item.tone] || "bg-slate-400"}`} />
                  {t(item.label)}
                </span>
              ))}
            </div>
            <span className="tabular-nums font-medium text-slate-500">
              {t("{0} 个站点", fmt(results.length))}
            </span>
          </div>
        </Card>

        {/* Right Synced Detail & List Panel */}
        <div className="flex flex-col gap-4">
          {selectedSite && (
            <Card className="border-emerald-200/90">
              <CardHeader
                title={t(selectedSite.name)}
                subtitle={t(selectedSite.address || selectedSite.region)}
                actions={
                  <button
                    type="button"
                    aria-label={t("关闭")}
                    onClick={() => setQuery({ focus: "" })}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                }
              />
              <div className="space-y-3 p-4">
                {building && selectedBuild && (
                  <Badge tone={buildStages[selectedBuild.stage]?.color}>
                    {t(buildStages[selectedBuild.stage]?.label || "")}
                  </Badge>
                )}
                {selectedService && (selectedSite.service || service) && (
                  <div className="space-y-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={selectedService.shade}>{t(selectedService.label)}</Badge>
                      <span className="tabular-nums text-xs font-semibold text-slate-900">
                        {formatRemainingTerm(selectedService.remaining, t, fmt)}
                      </span>
                    </div>
                    {selectedSite.service && (
                      <>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full ${
                              selectedService.shade === "rose"
                                ? "bg-rose-500"
                                : selectedService.shade === "amber"
                                  ? "bg-amber-500"
                                  : "bg-emerald-600"
                            }`}
                            style={{ width: `${selectedService.progressPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{t("7 年运维期")}</span>
                          <span className="tabular-nums">
                            {t("到期 {0}", selectedSite.service.end)}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {selectedNav && (
                    <a
                      href={selectedNav}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      {t("Google 导航")}
                    </a>
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      navigate(building ? "buildjob" : "site", { id: selectedSite.id })
                    }
                  >
                    {t(building ? "施工详情" : "站点详情")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("map", { mode: "tasks", near: selectedSite.id })}
                  >
                    {t("查附近待办")}
                  </Button>
                </div>

                {selectedOpenTickets.length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                    {selectedOpenTickets.map((tk) => (
                      <button
                        key={tk.id}
                        type="button"
                        onClick={() => navigate("ticket", { id: tk.id })}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-slate-50"
                      >
                        <span className="truncate font-medium text-slate-800">{t(tk.title)}</span>
                        <StatusBadge status={tk.status} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          )}

          <Card className="flex flex-1 flex-col overflow-hidden">
            <CardHeader
              title={origin ? t("{0}附近待办", t(origin.name)) : t("站点与任务")}
            />
            <div className="thin-scroll max-h-[430px] flex-1 divide-y divide-slate-100 overflow-y-auto">
              {visibleList.length === 0 ? (
                <EmptyState message={t("当前筛选范围内没有站点或任务")} className="py-8" />
              ) : (
                visibleList.map(({ site, tasks, distance, project }) => {
                  const isFocused = site.id === focus;
                  return (
                    <div
                      key={site.id}
                      onClick={() => setQuery({ focus: site.id })}
                      className={`flex cursor-pointer items-center justify-between gap-2.5 px-4 py-3 transition-colors ${
                        isFocused ? "bg-emerald-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-slate-900">
                          {t(site.name)}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-500">
                          {t(site.region)}
                          {distance != null ? ` · ${distance.toFixed(1)} km` : ""}
                          {tasks.length > 0 && !building && !service
                            ? ` · ${t("{0} 项待办", fmt(tasks.length))}`
                            : ""}
                        </div>
                      </div>
                      {building && project ? (
                        <Badge tone={buildStages[project.stage]?.color}>
                          {t(buildStages[project.stage]?.label || "")}
                        </Badge>
                      ) : service ? (
                        <Badge tone={serviceInfo(site).shade}>{t(serviceInfo(site).label)}</Badge>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate("site", { id: site.id });
                          }}
                          className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-emerald-700"
                        >
                          {t("详情")}
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
