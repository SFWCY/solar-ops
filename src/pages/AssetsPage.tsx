import React, { useMemo } from "react";
import { Plus } from "lucide-react";
import { d, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { PillTabs } from "@/components/ui/Tabs";

export const AssetsPage: React.FC = () => {
  const { params, navigate, setQuery } = useRouter();
  const { t } = useI18n();
  const { db, isAdmin, getSite, resolvePersonName, setModal } = useOps();

  const tab = params.tab || "";

  const devices = useMemo(
    () =>
      db.sites
        .flatMap((site) => site.equipment.map((device, index) => ({ device, site, index })))
        .sort((a, b) => (a.device.warranty || "9999").localeCompare(b.device.warranty || "9999")),
    [db.sites]
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("质保与备件")}
        subtitle={t("查看质保到期提醒，追溯设备更换与现场备件消耗。")}
        actions={
          isAdmin && (tab === "parts" ? (
            <Button variant="primary" onClick={() => setModal({ type: "part" })}>
              <Plus className="h-4 w-4" />
              {t("登记消耗")}
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => navigate("sites")}>
              {t(tab === "replacements" ? "在站点档案发起更换" : "在站点档案登记设备")}
            </Button>
          ))
        }
      />

      <PillTabs
        activeKey={tab}
        onChange={(nextTab) => setQuery({ tab: nextTab })}
        items={[
          { key: "", label: t("质保台账"), count: devices.length },
          { key: "replacements", label: t("设备更换"), count: db.replacements.length },
          { key: "parts", label: t("备件消耗"), count: db.parts.length },
        ]}
      />

      <Card className="overflow-hidden">
        {tab === "parts" ? (
          db.parts.length === 0 ? (
            <EmptyState message={t("暂无记录")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-[13px]">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t("日期")}</th>
                    <th className="px-4 py-2.5">{t("备件")}</th>
                    <th className="px-4 py-2.5">{t("数量")}</th>
                    <th className="px-4 py-2.5">{t("站点 / 工单")}</th>
                    <th className="px-4 py-2.5">{t("经手人")}</th>
                    <th className="px-4 py-2.5">{t("说明")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.parts.map((item) => {
                    const site = getSite(item.siteId);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="tabular-nums px-4 py-3">{item.date}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{t(item.name)}</td>
                        <td className="tabular-nums px-4 py-3">
                          {item.amount} {t(item.unit)}
                        </td>
                        <td className="px-4 py-3">
                          {site && (
                            <button
                              type="button"
                              onClick={() => navigate("site", { id: site.id })}
                              className="block font-medium text-slate-900 hover:text-emerald-700"
                            >
                              {t(site.name)}
                            </button>
                          )}
                          {item.ticketId && (
                            <button
                              type="button"
                              onClick={() => navigate("ticket", { id: item.ticketId })}
                              className="font-mono text-xs text-emerald-700 hover:underline"
                            >
                              {item.ticketId}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {t(resolvePersonName(item.actor))}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{t(item.notes)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : tab === "replacements" ? (
          db.replacements.length === 0 ? (
            <EmptyState message={t("暂无更换记录。打开任一站点设备档案可登记更换。")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-[13px]">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t("日期")}</th>
                    <th className="px-4 py-2.5">{t("站点")}</th>
                    <th className="px-4 py-2.5">{t("原设备")}</th>
                    <th className="px-4 py-2.5">{t("新设备")}</th>
                    <th className="px-4 py-2.5">{t("工单")}</th>
                    <th className="px-4 py-2.5">{t("原因")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.replacements.map((item) => {
                    const site = getSite(item.siteId);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="tabular-nums px-4 py-3">{item.date}</td>
                        <td className="px-4 py-3">
                          {site && (
                            <button
                              type="button"
                              onClick={() => navigate("site", { id: site.id })}
                              className="font-medium text-slate-900 hover:text-emerald-700"
                            >
                              {t(site.name)}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs">{item.oldSerial}</td>
                        <td className="px-4 py-3 font-mono text-xs">{item.serial}</td>
                        <td className="px-4 py-3 font-mono text-xs">{item.ticketId || "—"}</td>
                        <td className="px-4 py-3 text-slate-600">{t(item.notes)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("站点")}</th>
                  <th className="px-4 py-2.5">{t("设备 / 序列号")}</th>
                  <th className="px-4 py-2.5">{t("质保截止")}</th>
                  <th className="px-4 py-2.5">{t("提醒")}</th>
                  <th className="px-4 py-2.5 text-right">{t("操作")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {devices.map(({ device, site, index }) => (
                  <tr key={`${site.id}-${device.serial}`} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => navigate("site", { id: site.id })}
                        className="font-medium text-slate-900 hover:text-emerald-700"
                      >
                        {t(site.name)}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{t(device.model)}</div>
                      <div className="font-mono text-xs text-slate-500">{device.serial}</div>
                    </td>
                    <td className="tabular-nums px-4 py-3 text-slate-700">
                      {device.warranty || t("未记录")}
                    </td>
                    <td className="px-4 py-3">
                      {!device.warranty ? (
                        <Badge tone="slate">{t("未登记")}</Badge>
                      ) : device.warranty < today ? (
                        <Badge tone="rose">{t("已到期")}</Badge>
                      ) : device.warranty <= d(30) ? (
                        <Badge tone="amber">{t("30 天内到期")}</Badge>
                      ) : (
                        <Badge tone="emerald">{t("质保中")}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isAdmin && <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setModal({ type: "equipment", siteId: site.id, index })}
                      >
                        {t("编辑")}
                      </Button>}
                    </td>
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
