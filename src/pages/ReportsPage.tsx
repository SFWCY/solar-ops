import React, { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download, Printer } from "lucide-react";
import { today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { exportReportWorkbook } from "@/lib/excel";
import { isOpenTicket, isOverdueTicket } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { FieldLabel, Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

const PIE_COLORS = ["#059669", "#0284C7", "#D97706", "#7C3AED", "#E11D48", "#64748B"];

export const ReportsPage: React.FC = () => {
  const { navigate } = useRouter();
  const { t, fmt } = useI18n();
  const { db, getSite } = useOps();

  const [reportMonth, setReportMonth] = useState(today.slice(0, 7));
  const [reportSite, setReportSite] = useState("");

  const tickets = useMemo(
    () =>
      db.tickets.filter(
        (item) =>
          (!reportSite || reportSite === item.siteId) &&
          (item.created?.startsWith(reportMonth) || item.completed?.startsWith(reportMonth))
      ),
    [db.tickets, reportMonth, reportSite]
  );

  const loggedCount = tickets.filter((i) => i.created?.startsWith(reportMonth)).length;
  const doneCount = tickets.filter(
    (i) => i.completed?.startsWith(reportMonth) && i.status === "done"
  ).length;
  const openCount = tickets.filter(isOpenTicket).length;
  const lateCount = tickets.filter(isOverdueTicket).length;
  const completionRate = tickets.length ? Math.round((doneCount / tickets.length) * 100) : 0;

  const dailySeries = useMemo(() => {
    const map = new Map<string, { day: string; created: number; completed: number }>();
    for (const tk of tickets) {
      if (tk.created?.startsWith(reportMonth)) {
        const key = tk.created.slice(5);
        const cur = map.get(key) || { day: key, created: 0, completed: 0 };
        cur.created += 1;
        map.set(key, cur);
      }
      if (tk.completed?.startsWith(reportMonth) && tk.status === "done") {
        const key = tk.completed.slice(5);
        const cur = map.get(key) || { day: key, created: 0, completed: 0 };
        cur.completed += 1;
        map.set(key, cur);
      }
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
  }, [tickets, reportMonth]);

  const typeSeries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tk of tickets) {
      counts.set(tk.type, (counts.get(tk.type) || 0) + 1);
    }
    return [...counts.entries()].map(([name, value]) => ({ name: t(name), value }));
  }, [tickets, t]);

  const heading = `${reportSite ? t(getSite(reportSite)?.name || reportSite) : t("全部站点")} · ${reportMonth}`;

  return (
    <div className="space-y-4">
      <div className="no-print space-y-4">
        <PageHeader
          title={t("运维报告")}
          subtitle={t("按月汇总全部站点，或为单个站点生成报告。")}
          actions={
            <>
              <Button
                variant="secondary"
                onClick={() => exportReportWorkbook(reportMonth, tickets, getSite)}
              >
                <Download className="h-4 w-4 text-slate-500" />
                {t("导出 Excel 明细")}
              </Button>
              <Button variant="primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                {t("生成 PDF / 打印")}
              </Button>
            </>
          }
        />

        <Card className="p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
            <FieldLabel label={t("报告月份")}>
              <Input
                type="month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value || today.slice(0, 7))}
              />
            </FieldLabel>
            <FieldLabel label={t("站点范围")}>
              <Select
                value={reportSite}
                onValueChange={setReportSite}
                triggerClassName="w-full"
                options={[
                  { value: "", label: t("全部站点") },
                  ...db.sites.slice(0, 60).map((site) => ({
                    value: site.id,
                    label: `${site.id} · ${t(site.name)}`,
                  })),
                ]}
              />
            </FieldLabel>
          </div>
        </Card>

        {/* 4 Metric Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "登记", value: loggedCount, note: "" },
            { label: "完工", value: doneCount, note: t("按期完成率 {0}%", completionRate) },
            { label: "仍待办", value: openCount, note: "" },
            { label: "当前逾期", value: lateCount, note: "" },
          ].map((m) => (
            <Card key={m.label} className="p-4">
              <div className="text-xs font-medium text-slate-500">{t(m.label)}</div>
              <div className="tabular-nums mt-1.5 text-2xl font-semibold text-slate-900">
                {fmt(m.value)}
              </div>
              {m.note && <div className="mt-1 text-xs text-emerald-700">{m.note}</div>}
            </Card>
          ))}
        </div>

        {/* 2 Recharts Analytics Cards */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Card>
            <CardHeader title={t("每日登记与完工趋势")} />
            <div className="h-[240px] px-3 pb-3 pt-4">
              {dailySeries.length === 0 ? (
                <EmptyState message={t("该统计范围没有登记或完工的工单")} className="h-full" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailySeries} margin={{ top: 8, right: 12, left: -24, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "8px",
                        border: "1px solid #E2E8F0",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="created" name={t("登记")} fill="#0284C7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="completed" name={t("完工")} fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title={t("按类型分布")} />
            <div className="h-[240px] px-3 pb-3 pt-2">
              {typeSeries.length === 0 ? (
                <EmptyState message={t("该统计范围没有登记或完工的工单")} className="h-full" />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeSeries}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="45%"
                      innerRadius={45}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {typeSeries.map((_, index) => (
                        <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: "8px",
                        border: "1px solid #E2E8F0",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "11.5px" }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>
        </div>

        {/* Detail Table */}
        <Card className="overflow-hidden">
          <CardHeader title={t("运维明细 · {0}", heading)} />
          {tickets.length === 0 ? (
            <EmptyState message={t("该统计范围没有登记或完工的工单")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-[13px]">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">{t("编号")}</th>
                    <th className="px-4 py-2.5">{t("站点")}</th>
                    <th className="px-4 py-2.5">{t("工单")}</th>
                    <th className="px-4 py-2.5">{t("状态")}</th>
                    <th className="px-4 py-2.5">{t("执行人")}</th>
                    <th className="px-4 py-2.5">{t("完工日期")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickets.map((tk) => (
                    <tr
                      key={tk.id}
                      onClick={() => navigate("ticket", { id: tk.id })}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{tk.id}</td>
                      <td className="px-4 py-3 text-slate-700">{t(getSite(tk.siteId)?.name || "")}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{t(tk.title)}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={tk.status} />
                      </td>
                      <td className="px-4 py-3 text-slate-700">{t(tk.owner) || "—"}</td>
                      <td className="tabular-nums px-4 py-3 text-slate-700">{tk.completed || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Print Layout */}
      <article className="report-print-only space-y-4 p-4">
        <h1 className="text-xl font-bold">{t("光伏运维月报")}</h1>
        <p className="text-sm text-slate-600">
          {heading} · {t("泰国时间 · 演示数据")}
        </p>
        <p className="text-sm">
          {t("登记")} {loggedCount} · {t("完工")} {doneCount} · {t("仍待办")} {openCount} ·{" "}
          {t("当前逾期")} {lateCount}
        </p>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr>
              <th className="border p-2">{t("编号")}</th>
              <th className="border p-2">{t("站点")}</th>
              <th className="border p-2">{t("工单")}</th>
              <th className="border p-2">{t("执行人")}</th>
              <th className="border p-2">{t("完工日期")}</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((tk) => (
              <tr key={tk.id}>
                <td className="border p-2">{tk.id}</td>
                <td className="border p-2">{t(getSite(tk.siteId)?.name || "")}</td>
                <td className="border p-2">{t(tk.title)}</td>
                <td className="border p-2">{t(tk.owner) || "—"}</td>
                <td className="border p-2">{tk.completed || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </div>
  );
};
