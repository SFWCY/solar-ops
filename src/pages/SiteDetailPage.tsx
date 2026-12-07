import React from "react";
import { ArrowUpRight, HardHat, Navigation, Plus } from "lucide-react";
import { useI18n } from "@/i18n";
import { coordinates, formatRemainingTerm, googleNavUrl, serviceInfo } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";

export const SiteDetailPage: React.FC = () => {
  const { params, navigate } = useRouter();
  const { t, fmt } = useI18n();
  const { db, isAdmin, getSite, getBuild, resolvePersonName, setModal } = useOps();

  const site = getSite(params.id);
  if (!site) {
    return (
      <PageHeader
        title={t("站点未找到")}
        actions={
          <Button variant="secondary" onClick={() => navigate("sites")}>
            {t("返回站点档案")}
          </Button>
        }
      />
    );
  }

  const related = db.tickets.filter((tk) => tk.siteId === site.id);
  const plans = db.plans.filter((pl) => pl.siteId === site.id && pl.active);
  const nextPlanDate = plans.map((pl) => pl.date).sort()[0];
  const replacements = db.replacements.filter((r) => r.siteId === site.id);
  const buildJob = getBuild(site.id);
  const nav = googleNavUrl(site);
  const svc = serviceInfo(site);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t(site.name)}
        subtitle={`${site.id} · ${t(site.region)} · ${t(site.type)}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("sites")}>
              {t("站点列表")}
            </Button>
            {isAdmin && <Button variant="secondary" onClick={() => setModal({ type: "site-form", siteId: site.id })}>
              {t("编辑档案")}
            </Button>}
            {nav && (
              <a
                href={nav}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-hairline hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                {t("Google 导航")}
              </a>
            )}
            {buildJob && (
              <Button variant="secondary" onClick={() => navigate("buildjob", { id: site.id })}>
                <HardHat className="h-3.5 w-3.5 text-slate-500" />
                {t("施工记录")}
              </Button>
            )}
            {isAdmin && site.state === "在管" && (
              <Button
                variant="primary"
                onClick={() => setModal({ type: "ticket-form", siteId: site.id })}
              >
                <Plus className="h-4 w-4" />
                {t("登记报修")}
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("站点信息")} />
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-[13px]">
            <div>
              <dt className="text-xs text-slate-500">{t("服务状态")}</dt>
              <dd className="mt-1">
                <Badge tone={site.state === "在管" ? "emerald" : "slate"}>{t(site.state)}</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("装机容量")}</dt>
              <dd className="tabular-nums mt-1 font-medium text-slate-900">{site.capacity} kWp</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("运维负责人")}</dt>
              <dd className="mt-1 font-medium text-slate-900">{t(resolvePersonName(site.owner)) || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("安装日期")}</dt>
              <dd className="tabular-nums mt-1 text-slate-800">{site.date || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("联系人")}</dt>
              <dd className="mt-1 text-slate-800">{t(site.contact) || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("电话")}</dt>
              <dd className="mt-1 text-slate-800">
                {site.phone ? (
                  <a
                    href={`tel:${site.phone.replace(/[^+\d]/g, "")}`}
                    className="text-emerald-700 hover:underline"
                  >
                    {site.phone}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">{t("地址")}</dt>
              <dd className="mt-1 text-slate-800">{t(site.address) || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("坐标")}</dt>
              <dd className="mt-1 font-mono text-xs text-slate-700">
                {coordinates(site) ? `${site.lat}, ${site.lng}` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">{t("下次巡检")}</dt>
              <dd className="tabular-nums mt-1 text-slate-800">{nextPlanDate || "—"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-slate-500">{t("到达说明")}</dt>
              <dd className="mt-1 text-slate-800">{t(site.access) || "—"}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <CardHeader
            title={t("工单与巡检")}
            actions={
              <button
                type="button"
                onClick={() => navigate("tickets", { site: site.id })}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                {t("全部关联工单")}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            }
          />
          <div className="divide-y divide-slate-100">
            {related.length === 0 ? (
              <EmptyState message={t("此站点还没有工单")} className="py-8" />
            ) : (
              related.slice(0, 8).map((tk) => (
                <button
                  key={tk.id}
                  type="button"
                  onClick={() => navigate("ticket", { id: tk.id })}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-slate-900">
                      {t(tk.title)}
                    </div>
                    <div className="tabular-nums mt-0.5 text-xs text-slate-500">
                      <span className="font-mono">{tk.id}</span> · {tk.due}
                    </div>
                  </div>
                  <StatusBadge status={tk.status} />
                </button>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* 7-Year Service Term */}
      <Card>
        <CardHeader
          title={t("7 年运维服务期")}
          actions={
            site.state === "待移交" ? (
              buildJob ? (
                <Button variant="secondary" size="sm" onClick={() => navigate("buildjob", { id: site.id })}>
                  {t("施工详情")}
                </Button>
              ) : null
            ) : isAdmin && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setModal({ type: "service-edit", siteId: site.id })}
              >
                {t(site.service ? "调整服务期" : "补录服务期")}
              </Button>
            )
          }
        />
        <div className="p-4">
          {site.service ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">{t("服务期进度")}</span>
                  <span className="tabular-nums font-semibold text-slate-900">
                    {t("已运行 {0}%", svc.progressPct)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${
                      svc.shade === "rose"
                        ? "bg-rose-500"
                        : svc.shade === "amber"
                          ? "bg-amber-500"
                          : "bg-emerald-600"
                    }`}
                    style={{ width: `${svc.progressPct}%` }}
                  />
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-4 text-[13px] sm:grid-cols-5">
                <div>
                  <dt className="text-xs text-slate-500">{t("服务状态")}</dt>
                  <dd className="mt-1">
                    <Badge tone={svc.shade}>{t(svc.label)}</Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("剩余时间")}</dt>
                  <dd className="tabular-nums mt-1 font-medium text-slate-900">
                    {formatRemainingTerm(svc.remaining, t, fmt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("开始日期")}</dt>
                  <dd className="tabular-nums mt-1 text-slate-800">{site.service.start}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("到期日期")}</dt>
                  <dd className="tabular-nums mt-1 text-slate-800">{site.service.end}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("起算依据")}</dt>
                  <dd className="mt-1 text-slate-800">{t(site.service.source)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <EmptyState
              message={t(
                site.state === "待移交"
                  ? "并网审核通过后，从施工页发起运维移交。"
                  : "原有站点可补录合同确认的服务开始日期。"
              )}
              className="py-5"
            />
          )}
        </div>
      </Card>

      {/* Equipment & Replacement */}
      <Card className="overflow-hidden">
        <CardHeader
          title={t("设备档案")}
          actions={isAdmin &&
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setModal({ type: "equipment", siteId: site.id })}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("登记设备")}
            </Button>
          }
        />
        {site.equipment.length === 0 ? (
          <EmptyState message={t("此站点还未登记设备")} className="py-6" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("设备型号")}</th>
                  <th className="px-4 py-2.5">{t("序列号")}</th>
                  <th className="px-4 py-2.5">{t("质保到期")}</th>
                  {isAdmin && <th className="px-4 py-2.5 text-right">{t("操作")}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {site.equipment.map((device, index) => (
                  <tr key={device.serial} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{t(device.model)}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{device.serial}</td>
                    <td className="tabular-nums px-4 py-2.5 text-slate-700">
                      {device.warranty || t("未记录")}
                    </td>
                    {isAdmin && <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setModal({ type: "equipment", siteId: site.id, index })}
                        >
                          {t("编辑")}
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setModal({
                              type: "equipment",
                              siteId: site.id,
                              index,
                              replacement: true,
                            })
                          }
                        >
                          {t("更换")}
                        </Button>
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title={t("设备更换历史")} />
        {replacements.length === 0 ? (
          <EmptyState message={t("此站点暂无设备更换记录")} className="py-6" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("日期")}</th>
                  <th className="px-4 py-2.5">{t("原设备")}</th>
                  <th className="px-4 py-2.5">{t("新设备")}</th>
                  <th className="px-4 py-2.5">{t("关联工单")}</th>
                  <th className="px-4 py-2.5">{t("说明")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {replacements.map((entry) => (
                  <tr key={entry.id}>
                    <td className="tabular-nums px-4 py-2.5">{entry.date}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{entry.oldSerial}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{entry.serial}</td>
                    <td className="px-4 py-2.5 font-mono text-xs">{entry.ticketId || "—"}</td>
                    <td className="px-4 py-2.5 text-slate-600">{t(entry.notes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
