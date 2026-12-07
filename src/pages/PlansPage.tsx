import React from "react";
import { AlarmClock, Plus } from "lucide-react";
import { d, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { Callout, EmptyState } from "@/components/ui/Feedback";
import { PillTabs } from "@/components/ui/Tabs";

export const PlansPage: React.FC = () => {
  const { params, navigate, setQuery } = useRouter();
  const { t, fmt } = useI18n();
  const { db, isAdmin, getSite, resolvePersonName, setModal, generatePlans } = useOps();

  const isTemplate = params.tab === "templates";
  const selected = db.plans.filter(
    (plan) => !params.due || (plan.active && plan.date >= today && plan.date <= d(14))
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("巡检计划")}
        subtitle={t("按固定周期或实际完工时间排下一次作业，并用检查清单记录现场结果。")}
        actions={
          isAdmin && (isTemplate ? (
            <Button variant="primary" onClick={() => setModal({ type: "template" })}>
              <Plus className="h-4 w-4" />
              {t("新建模板")}
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => generatePlans(true)}>
                <AlarmClock className="h-4 w-4 text-emerald-600" />
                {t("运行本轮调度")}
              </Button>
              <Button variant="primary" onClick={() => setModal({ type: "plan" })}>
                <Plus className="h-4 w-4" />
                {t("新建计划")}
              </Button>
            </>
          ))
        }
      />

      <PillTabs
        activeKey={isTemplate ? "templates" : "plans"}
        onChange={(key) => setQuery({ tab: key === "templates" ? "templates" : "" })}
        items={[
          { key: "plans", label: t("巡检计划"), count: db.plans.length },
          { key: "templates", label: t("巡检模板"), count: db.templates.length },
        ]}
      />

      {isTemplate ? (
        <Card className="overflow-hidden">
          <CardHeader title={t("标准检查清单")} />
          {db.templates.length === 0 ? (
            <EmptyState message={t("暂无记录")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t("模板")}</th>
                    <th className="px-4 py-2.5">{t("任务类型")}</th>
                    <th className="px-4 py-2.5">{t("检查项")}</th>
                    <th className="px-4 py-2.5 text-right">{t("操作")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.templates.map((tp) => (
                    <tr key={tp.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{t(tp.name)}</td>
                      <td className="px-4 py-3 text-slate-600">{t(tp.type)}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {tp.items.map((item) => t(item)).join(" · ")}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isAdmin && <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setModal({ type: "template", templateId: tp.id })}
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
      ) : (
        <div className="space-y-4">
          <Callout>
            {t(
              "提前 14 天生成工单，提前 7 天提醒排期，提前 1 天提醒执行。演示站进入页面时或点击「运行本轮调度」执行。"
            )}
          </Callout>

          <Card className="overflow-hidden">
            <CardHeader
              title={t(params.due ? "近 14 天应巡检" : "周期计划")}
              actions={
                params.due ? (
                  <button
                    type="button"
                    onClick={() => navigate("plans")}
                    className="text-xs font-medium text-emerald-700 hover:underline"
                  >
                    {t("全部计划")}
                  </button>
                ) : null
              }
            />
            {selected.length === 0 ? (
              <EmptyState message={t("没有匹配的记录")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-left text-[13px]">
                  <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">{t("计划 / 站点")}</th>
                      <th className="px-4 py-2.5">{t("周期")}</th>
                      <th className="px-4 py-2.5">{t("下次应做")}</th>
                      <th className="px-4 py-2.5">{t("负责人")}</th>
                      <th className="px-4 py-2.5">{t("状态")}</th>
                      <th className="px-4 py-2.5">{t("本期工单")}</th>
                      <th className="px-4 py-2.5 text-right">{t("操作")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selected.map((plan) => {
                      const site = getSite(plan.siteId);
                      const ticket = db.tickets.find(
                        (item) => item.planId === plan.id && item.occurrence === plan.date
                      );
                      return (
                        <tr key={plan.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <div className="font-medium text-slate-900">{t(plan.name)}</div>
                            {site && (
                              <button
                                type="button"
                                onClick={() => navigate("site", { id: site.id })}
                                className="mt-0.5 text-xs text-slate-500 hover:text-emerald-700"
                              >
                                {t(site.name)}
                              </button>
                            )}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-slate-600">
                            {t(plan.mode)} · {t("{0} 天", fmt(plan.cycle))}
                          </td>
                          <td className="tabular-nums px-4 py-3 text-slate-800">{plan.date}</td>
                          <td className="px-4 py-3 text-slate-700">
                            {t(resolvePersonName(plan.owner) || "待派单")}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={plan.active ? "emerald" : "slate"}>
                              {t(plan.active ? "启用" : "暂停")}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {ticket ? (
                              <button
                                type="button"
                                onClick={() => navigate("ticket", { id: ticket.id })}
                                className="font-mono text-xs font-medium text-emerald-700 hover:underline"
                              >
                                {ticket.id}
                              </button>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isAdmin && <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setModal({ type: "plan", planId: plan.id })}
                            >
                              {t("编辑")}
                            </Button>}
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
      )}
    </div>
  );
};
