import React from "react";
import { Download, PackagePlus, Plus, Upload } from "lucide-react";
import { demoKits, thailand, today, validDate } from "@/data/seed";
import { useI18n } from "@/i18n";
import { exportStockHistory, exportStockLedger, exportStockPlan } from "@/lib/warehouse-excel";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { StockImportModal } from "@/components/modals/StockImportModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { Callout, EmptyState } from "@/components/ui/Feedback";
import { FieldLabel, Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { PillTabs } from "@/components/ui/Tabs";

export const WarehousePage: React.FC = () => {
  const { params, navigate, setQuery } = useRouter();
  const { lang, t, fmt } = useI18n();
  const { db, isAdmin, stockBalance, stockAlerts, availableTeams, resolvePersonName, getSite, setModal, showToast } = useOps();
  const [importOpen, setImportOpen] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);

  const tab = params.tab === "stock" || params.tab === "history" ? params.tab : "plan";
  const chosenDate = validDate(params.date || "") ? params.date : today;
  const team = params.team || "";
  const from = validDate(params.from || "") ? params.from : "";
  const to = validDate(params.to || "") ? params.to : "";
  const moveType = params.move || "";
  const invalidRange = Boolean(from && to && from > to);
  const visibleMoves = db.stockMoves.filter((move) =>
    (!moveType || move.type === moveType) && (!from || move.date >= from) && (!to || move.date <= to)
  );

  const issuedSites = new Set(
    db.stockMoves.filter((m) => m.type === "出库").flatMap((m) => m.siteIds || [])
  );
  const dayJobs = db.construction.filter(
    (job) => job.installDate === chosenDate && (!team || job.team === team)
  );
  const pendingJobs = dayJobs.filter((job) => !issuedSites.has(job.siteId) && !job.handoff);
  const jobStatus = (job: (typeof dayJobs)[number]) =>
    issuedSites.has(job.siteId) ? "已出库" : job.handoff ? "已移交" : "待出库";

  const lineSlots = new Map<string, number>();
  for (const job of pendingJobs) {
    const kit = demoKits.find((k) => k.id === job.kitId);
    if (!kit) continue;
    for (const [sku, qty] of Object.entries(kit.amounts)) {
      lineSlots.set(sku, (lineSlots.get(sku) || 0) + qty);
    }
  }
  const requiredLines = Array.from(lineSlots, ([sku, qty]) => ({ sku, qty }));
  const shortfalls = requiredLines.filter(({ sku, qty }) => qty > (stockBalance.get(sku) || 0));

  const formatQty = (qty: number, unit: string) => `${fmt(qty)} ${t(unit)}`;

  const latestReceiptBySku = new Map<string, { date: string; qty: number }>();
  for (const move of db.stockMoves) {
    if (move.type !== "入库") continue;
    for (const line of move.lines || []) {
      const prev = latestReceiptBySku.get(line.sku);
      if (!prev || move.date > prev.date) {
        latestReceiptBySku.set(line.sku, { date: move.date, qty: line.qty });
      }
    }
  }

  const canExport = tab === "stock" ? db.skus.length > 0
    : tab === "history" ? visibleMoves.length > 0 && !invalidRange
    : dayJobs.length > 0;

  async function exportExcel() {
    setExporting(true);
    try {
      if (tab === "stock") {
        await exportStockLedger(today, db.skus, stockBalance, latestReceiptBySku, t);
      } else if (tab === "history") {
        const period = from || to ? `${from || t("不限")}_${to || t("不限")}` : today;
        await exportStockHistory(period, visibleMoves, db.skus, resolvePersonName, t);
      } else {
        await exportStockPlan(
          chosenDate, team, requiredLines,
          dayJobs.map((job) => ({
            id: job.siteId,
            team: job.team,
            kit: demoKits.find((kit) => kit.id === job.kitId)?.name || job.kitId,
            status: jobStatus(job),
          })),
          db.skus, stockBalance, t,
        );
      }
    } catch {
      showToast("无法下载 Excel 文件。");
    } finally {
      setExporting(false);
    }
  }

  const warehouseKpis = [
    {
      label: "物料型号总数",
      value: fmt(db.skus.length),
      sub: t("库存台账在管型号"),
      tone: "text-slate-900",
      onClick: () => setQuery({ tab: "stock", date: chosenDate }),
    },
    {
      label: "低库存预警型号",
      value: fmt(stockAlerts.length),
      sub: stockAlerts.length > 0 ? t("需补货") : t("充足"),
      tone: stockAlerts.length > 0 ? "text-rose-600" : "text-emerald-700",
      onClick: () => setQuery({ tab: "stock", date: chosenDate }),
    },
    {
      label: "今日计划安装户数",
      value: fmt(dayJobs.length),
      sub: chosenDate,
      tone: "text-slate-900",
      onClick: () => setQuery({ tab: "plan", date: chosenDate }),
    },
    {
      label: "今日待发料户数",
      value: fmt(pendingJobs.length),
      sub: t("{0} 户已发料", fmt(dayJobs.filter((j) => issuedSites.has(j.siteId)).length)),
      tone: pendingJobs.length > 0 ? "text-amber-600" : "text-emerald-700",
      onClick: () => setQuery({ tab: "plan", date: chosenDate }),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("仓库管理")}
        subtitle={t("按型号记录库存与进货，按当天实际排期汇总各户的安装用料。")}
        actions={
          <>
            <Button variant="secondary" onClick={exportExcel} disabled={!canExport || exporting}>
              <Download className="h-4 w-4" />
              {t(exporting ? "正在导出…" : "导出 Excel")}
            </Button>
            {isAdmin && <Button variant="secondary" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" />
              {t("导入进货")}
            </Button>}
            {isAdmin && tab === "stock" && (
              <Button variant="secondary" onClick={() => setModal({ type: "sku-form" })}>
                <Plus className="h-4 w-4" />
                {t("新增物料型号")}
              </Button>
            )}
            {isAdmin && <Button variant="primary" onClick={() => setModal({ type: "stock-receive" })}>
              <PackagePlus className="h-4 w-4" />
              {t("登记进货")}
            </Button>}
          </>
        }
      />

      {/* Warehouse KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {warehouseKpis.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className="rounded-lg border border-slate-200/90 bg-white p-3.5 text-left shadow-hairline transition-all hover:border-emerald-300"
          >
            <div className="text-xs font-medium text-slate-500">{t(item.label)}</div>
            <div className={`tabular-nums mt-1 text-2xl font-semibold ${item.tone}`}>
              {item.value}
            </div>
            <div className="tabular-nums mt-0.5 text-[11.5px] text-slate-500">{item.sub}</div>
          </button>
        ))}
      </div>

      <PillTabs
        activeKey={tab}
        onChange={(nextTab) => setQuery({ tab: nextTab, date: chosenDate })}
        items={[
          { key: "plan", label: t("每日安装备货") },
          { key: "stock", label: t("库存台账"), count: stockAlerts.length || undefined },
          { key: "history", label: t("出入库记录") },
        ]}
      />

      {tab === "plan" && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
              <FieldLabel label={t("计划安装日")}>
                <Input
                  type="date"
                  value={chosenDate}
                  onChange={(e) => setQuery({ date: e.target.value || today })}
                />
              </FieldLabel>
              <FieldLabel label={t("安装大队")}>
                <Select
                  value={team}
                  onValueChange={(v) => setQuery({ team: v })}
                  ariaLabel={t("选择安装大队")}
                  triggerClassName="w-full"
                  options={[
                    { value: "", label: t("全部安装大队") },
                    ...availableTeams.map((tm) => ({ value: tm, label: t(tm) })),
                  ]}
                />
              </FieldLabel>
            </div>
          </Card>

          {shortfalls.length > 0 && (
            <Callout tone="warn">
              {t("有 {0} 个型号库存不足，补货后可确认本批出库。", fmt(shortfalls.length))}
            </Callout>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Card className="overflow-hidden">
              <CardHeader title={t("型号需求与库存核对")} />
              {requiredLines.length === 0 ? (
                <EmptyState message={t("当日没有待发物料")} className="py-8" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full whitespace-nowrap text-left text-[13px]">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">{t("型号 / 物料")}</th>
                        <th className="px-4 py-2.5">{t("待出库需求")}</th>
                        <th className="px-4 py-2.5">{t("当前库存")}</th>
                        <th className="px-4 py-2.5">{t("预计出库后")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {requiredLines.map(({ sku, qty }) => {
                        const item = db.skus.find((entry) => entry.id === sku);
                        if (!item) return null;
                        const current = stockBalance.get(sku) || 0;
                        const remaining = current - qty;
                        return (
                          <tr key={sku}>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-900">{t(item.model)}</div>
                              <div className="font-mono text-xs text-slate-500">{sku}</div>
                            </td>
                            <td className="tabular-nums px-4 py-3">{formatQty(qty, item.unit)}</td>
                            <td className="tabular-nums px-4 py-3">{formatQty(current, item.unit)}</td>
                            <td className="tabular-nums px-4 py-3">
                              {remaining < 0 ? (
                                <Badge tone="rose">
                                  {t("缺 {0}", formatQty(-remaining, item.unit))}
                                </Badge>
                              ) : remaining < item.min ? (
                                <Badge tone="amber">
                                  {formatQty(remaining, item.unit)} · {t("低于下限")}
                                </Badge>
                              ) : (
                                <span className="text-slate-700">{formatQty(remaining, item.unit)}</span>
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

            <Card>
              <CardHeader
                title={t("当日安装住户")}
                actions={
                  isAdmin && pendingJobs.length > 0 && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setModal({ type: "stock-issue", date: chosenDate, team })
                      }
                    >
                      {t("确认当日出库")}
                    </Button>
                  )
                }
              />
              <div className="divide-y divide-slate-100">
                <div className="flex items-center justify-between bg-slate-50/70 px-4 py-2.5 text-xs">
                  <strong className="text-slate-900">
                    {t("{0} 户计划安装", fmt(dayJobs.length))}
                  </strong>
                  <span className="text-slate-500">
                    {t(
                      "{0} 户已发料 · {1} 户待发料",
                      fmt(dayJobs.filter((j) => issuedSites.has(j.siteId)).length),
                      fmt(pendingJobs.length)
                    )}
                  </span>
                </div>
                {dayJobs.length === 0 ? (
                  <EmptyState message={t("当天没有安排安装的住户")} className="py-8" />
                ) : (
                  dayJobs.map((job) => {
                    const site = getSite(job.siteId);
                    const kit = demoKits.find((k) => k.id === job.kitId);
                    if (!site) return null;
                    return (
                      <button
                        key={site.id}
                        type="button"
                        onClick={() => navigate("buildjob", { id: site.id })}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-slate-900">
                            {t(site.name)}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-slate-500">
                            {t(job.team || "未排队")} · {t(kit?.name || "")}
                          </div>
                        </div>
                        <Badge
                          tone={
                            issuedSites.has(site.id)
                              ? "emerald"
                              : job.handoff
                                ? "slate"
                                : "amber"
                          }
                        >
                          {t(jobStatus(job))}
                        </Badge>
                      </button>
                    );
                  })
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "stock" && (
        <div className="space-y-4">
          {stockAlerts.length > 0 && (
            <Callout tone="warn">
              {t("{0} 个型号低于库存下限。登记入库后会重新核算。", fmt(stockAlerts.length))}
            </Callout>
          )}
          <Card className="overflow-hidden">
            <CardHeader title={t("现存库存")} />
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-[13px]">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t("型号 / 物料")}</th>
                    <th className="px-4 py-2.5">{t("现存库存")}</th>
                    <th className="px-4 py-2.5">{t("库存下限")}</th>
                    <th className="px-4 py-2.5">{t("最近进货")}</th>
                    <th className="px-4 py-2.5">{t("预警")}</th>
                    <th className="px-4 py-2.5 text-right">{t("操作")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.skus.map((sku) => {
                    const qty = stockBalance.get(sku.id) || 0;
                    const low = qty < sku.min;
                    const ratio = Math.min(100, Math.round((qty / Math.max(1, sku.min * 2)) * 100));
                    const latest = latestReceiptBySku.get(sku.id);
                    return (
                      <tr key={sku.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{t(sku.model)}</div>
                          <div className="font-mono text-xs text-slate-500">{sku.id}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="tabular-nums font-medium text-slate-900">
                            {formatQty(qty, sku.unit)}
                          </div>
                          <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${low ? "bg-rose-500" : "bg-emerald-600"}`}
                              style={{ width: `${ratio}%` }}
                            />
                          </div>
                        </td>
                        <td className="tabular-nums px-4 py-3 text-slate-600">
                          {formatQty(sku.min, sku.unit)}
                        </td>
                        <td className="px-4 py-3">
                          {latest ? (
                            <div>
                              <div className="tabular-nums text-xs font-medium text-slate-800">
                                {latest.date}
                              </div>
                              <div className="tabular-nums text-[11.5px] text-emerald-700">
                                +{formatQty(latest.qty, sku.unit)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={low ? "rose" : "emerald"}>{t(low ? "需补货" : "充足")}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isAdmin && <div className="inline-flex gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setModal({ type: "sku-form", skuId: sku.id })}
                            >
                              {t("编辑型号")}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setModal({ type: "stock-receive", skuId: sku.id })}
                            >
                              {t("入库")}
                            </Button>
                          </div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === "history" && (
        <Card className="overflow-hidden">
          <CardHeader title={t("库存流水")} subtitle={t("当前 {0} 笔流水，导出沿用此筛选。", fmt(visibleMoves.length))} />
          <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-3">
            <FieldLabel label={t("开始日期")}>
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setQuery({ from: e.target.value })} />
            </FieldLabel>
            <FieldLabel label={t("结束日期")}>
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setQuery({ to: e.target.value })} />
            </FieldLabel>
            <FieldLabel label={t("流水类型")}>
              <Select
                value={moveType}
                onValueChange={(v) => setQuery({ move: v })}
                ariaLabel={t("流水类型")}
                triggerClassName="w-full"
                options={[
                  { value: "", label: t("全部") },
                  ...["期初", "入库", "出库"].map((type) => ({ value: type, label: t(type) })),
                ]}
              />
            </FieldLabel>
          </div>
          {invalidRange ? <EmptyState message={t("结束日期须等于或晚于开始日期。")} className="py-8" />
            : visibleMoves.length === 0 ? <EmptyState message={t("没有符合筛选条件的库存流水。")} className="py-8" />
            : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("业务日期 / 登记时间")}</th>
                  <th className="px-4 py-2.5">{t("流水 / 类型")}</th>
                  <th className="px-4 py-2.5">{t("型号与数量")}</th>
                  <th className="px-4 py-2.5">{t("安装去向")}</th>
                  <th className="px-4 py-2.5">{t("经手人 / 备注")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleMoves.map((move) => (
                  <tr key={move.id} className="hover:bg-slate-50">
                    <td className="tabular-nums px-4 py-3">
                      <div className="text-slate-900">{move.date}</div>
                      {move.createdAt && (
                        <div className="text-xs text-slate-500">
                          {new Intl.DateTimeFormat(lang, {
                            timeZone: thailand,
                            timeStyle: "short",
                          }).format(new Date(move.createdAt))}{" "}
                          ICT
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="mr-2 font-mono text-xs text-slate-600">{move.id}</span>
                      <Badge tone={move.type === "入库" ? "emerald" : move.type === "出库" ? "sky" : "slate"}>
                        {t(move.type)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {move.lines.map(({ sku, qty }) => {
                        const unit = db.skus.find((i) => i.id === sku)?.unit || "";
                        return (
                          <div key={sku} className="tabular-nums text-xs text-slate-700">
                            <span className="font-mono">{sku}</span> · {formatQty(qty, unit)}
                          </div>
                        );
                      })}
                    </td>
                    <td className="px-4 py-3">
                      {move.siteIds?.length ? (
                        <div>
                          <div className="text-xs font-medium text-slate-900">
                            {t("{0} 户", fmt(move.siteIds.length))}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {move.siteIds.map((sid) => (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => navigate("buildjob", { id: sid })}
                                className="font-mono text-xs text-emerald-700 hover:underline"
                              >
                                {sid}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-900">{t(resolvePersonName(move.operator))}</div>
                      <div className="text-xs text-slate-500">{t(move.notes)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </Card>
      )}
      {importOpen && (
        <StockImportModal
          onClose={() => setImportOpen(false)}
          onImported={() => setQuery({ tab: "history", from: "", to: "", move: "入库" })}
        />
      )}
    </div>
  );
};
