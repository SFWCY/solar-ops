import React, { useMemo } from "react";
import { Download, MoreHorizontal, Plus, Sun, Upload } from "lucide-react";
import { useI18n } from "@/i18n";
import { exportSitesWorkbook } from "@/lib/excel";
import { formatRemainingTerm, serviceInfo } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { SearchInput } from "@/components/ui/Input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/Overlay";
import { Select } from "@/components/ui/Select";

export const SitesPage: React.FC = () => {
  const { params, phonePage, navigate, setQuery } = useRouter();
  const { t, fmt } = useI18n();
  const { db, isAdmin, resolvePersonName, setModal } = useOps();

  const { q = "", r = "", s = "", p = "1" } = params;

  const regions = useMemo(
    () => [...new Set(db.sites.map((site) => site.region))].filter(Boolean).sort(),
    [db.sites]
  );

  const matching = useMemo(() => {
    const query = q.trim().toLowerCase();
    return db.sites.filter(
      (site) =>
        (!r || site.region === r) &&
        (!s || site.state === s) &&
        (!query ||
          [site.id, site.name, site.contact, site.phone, ...site.equipment.map((d) => d.serial)].some(
            (val) => [val, t(val || "")].some((txt) => String(txt || "").toLowerCase().includes(query))
          ))
    );
  }, [db.sites, r, s, q, t]);

  const pageSize = 15;
  const last = Math.max(1, Math.ceil(matching.length / pageSize));
  const page = Math.min(last, Math.max(1, parseInt(p, 10) || 1));
  const pageSites = matching.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("站点档案")}
        subtitle={phonePage ? undefined : t("管理站点位置、联系人、设备和历次运维记录。")}
        actions={
          <>
            {phonePage ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary">
                    <MoreHorizontal className="h-4 w-4" />
                    {t("更多操作")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {isAdmin && <DropdownMenuItem onSelect={() => setModal({ type: "site-import" })}>
                    <Upload className="h-4 w-4 text-slate-400" />
                    {t("Excel 导入")}
                  </DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => exportSitesWorkbook(db.sites)}>
                    <Download className="h-4 w-4 text-slate-400" />
                    {t("导出 Excel")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <>
                {isAdmin && <Button variant="secondary" onClick={() => setModal({ type: "site-import" })}>
                  <Upload className="h-4 w-4 text-slate-500" />
                  {t("Excel 导入")}
                </Button>}
                <Button variant="secondary" onClick={() => exportSitesWorkbook(db.sites)}>
                  <Download className="h-4 w-4 text-slate-500" />
                  {t("导出 Excel")}
                </Button>
              </>
            )}
            {isAdmin && <Button variant="primary" onClick={() => setModal({ type: "site-form" })}>
              <Plus className="h-4 w-4" />
              {t("新增站点")}
            </Button>}
          </>
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3.5">
          <SearchInput
            value={q}
            onChange={(e) => setQuery({ q: e.target.value, p: "" })}
            placeholder={t("搜索站名、编号、联系人或设备序列号")}
            className="min-w-[200px] flex-1"
          />
          <Select
            value={r}
            onValueChange={(v) => setQuery({ r: v, p: "" })}
            ariaLabel={t("筛选区域")}
            options={[
              { value: "", label: t("所有区域") },
              ...regions.map((reg) => ({ value: reg, label: t(reg) })),
            ]}
          />
          <Select
            value={s}
            onValueChange={(v) => setQuery({ s: v, p: "" })}
            ariaLabel={t("筛选服务状态")}
            options={[
              { value: "", label: t("所有状态") },
              ...["在管", "待移交", "暂停", "终止服务"].map((st) => ({ value: st, label: t(st) })),
            ]}
          />
        </div>

        {pageSites.length === 0 ? (
          <EmptyState message={t("没有符合筛选条件的站点")} />
        ) : phonePage ? (
          <div className="divide-y divide-slate-100">
            {pageSites.map((site) => (
              <button
                key={site.id}
                type="button"
                onClick={() => navigate("site", { id: site.id })}
                className="flex w-full items-start gap-3 p-3.5 text-left transition-colors hover:bg-slate-50"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
                  <Sun className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-slate-900">
                    {t(site.name)}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500">
                    <span className="font-mono">{site.id}</span> · {t(site.region)} ·{" "}
                    {site.capacity} kWp
                  </div>
                  <div className="mt-1.5">
                    <Badge tone={site.state === "在管" ? "emerald" : "slate"}>
                      {t(site.state)}
                    </Badge>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-[13px]">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{t("站点 / 编号")}</th>
                  <th className="px-4 py-2.5">{t("区域")}</th>
                  <th className="px-4 py-2.5">{t("类型")}</th>
                  <th className="px-4 py-2.5">{t("装机容量")}</th>
                  <th className="px-4 py-2.5">{t("负责人")}</th>
                  <th className="px-4 py-2.5">{t("服务状态")}</th>
                  <th className="px-4 py-2.5">{t("服务期")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageSites.map((site) => {
                  const svc = serviceInfo(site);
                  return (
                    <tr
                      key={site.id}
                      onClick={() => navigate("site", { id: site.id })}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{t(site.name)}</div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500">{site.id}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{t(site.region)}</td>
                      <td className="px-4 py-3 text-slate-600">{t(site.type)}</td>
                      <td className="tabular-nums px-4 py-3 text-slate-800">{site.capacity} kWp</td>
                      <td className="px-4 py-3 text-slate-700">
                        {t(resolvePersonName(site.owner) || "未分配")}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={site.state === "在管" ? "emerald" : "slate"}>
                          {t(site.state)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {svc.remaining === null ? (
                          <span className="text-xs text-slate-400">
                            {t(site.state === "待移交" ? "并网后待移交" : "未登记服务期")}
                          </span>
                        ) : (
                          <div>
                            <Badge tone={svc.shade}>{t(svc.label)}</Badge>
                            <div className="tabular-nums mt-1 text-[11.5px] font-medium text-slate-700">
                              {svc.remaining > 0
                                ? formatRemainingTerm(svc.remaining, t, fmt)
                                : t("到期 {0}", site.service!.end)}
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-xs text-slate-600">
          <span className="tabular-nums">
            {t("共 {0} 个站点 · 第 {1} / {2} 页", fmt(matching.length), page, last)}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1}
              onClick={() => setQuery({ p: page - 1 })}
            >
              {t("上一页")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= last}
              onClick={() => setQuery({ p: page + 1 })}
            >
              {t("下一页")}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
