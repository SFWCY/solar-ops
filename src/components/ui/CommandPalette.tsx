import React, { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, ClipboardList, Search, Sun } from "lucide-react";
import { useI18n } from "@/i18n";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { Dialog } from "./Dialog";
import { SearchInput } from "./Input";
import { Button } from "./Button";
import { EmptyState } from "./Feedback";

export const CommandPalette: React.FC = () => {
  const { db, getSite, modal, closeModal } = useOps();
  const { t, lang, fmt } = useI18n();
  const { navigate } = useRouter();
  const [query, setQuery] = useState("");
  const open = modal.type === "global-search";

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const entries = useMemo(() => {
    const norm = (val: unknown) => String(val ?? "").trim().toLocaleLowerCase(lang);
    const make = (
      type: "site" | "ticket",
      id: string,
      name: string,
      description: string | undefined,
      extraFields: string[]
    ) => ({
      type,
      id,
      name,
      description: description || "",
      titleKey: norm(t(name)),
      keys: [id, name, description || "", ...extraFields].flatMap((v) => [norm(v), norm(t(v))]),
    });
    return [
      ...db.sites.map((s) =>
        make("site", s.id, s.name, s.region, [s.contact, ...s.equipment.map((d) => d.serial)])
      ),
      ...db.tickets.map((tk) => make("ticket", tk.id, tk.title, getSite(tk.siteId)?.name, [])),
    ];
  }, [db.sites, db.tickets, getSite, lang, t]);

  const matches = useMemo(() => {
    const norm = (val: string) => val.trim().toLocaleLowerCase(lang);
    const words = norm(query).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const joined = words.join(" ");
    const rank = (item: (typeof entries)[number]) =>
      item.id.toLowerCase() === joined ? 0 : item.titleKey.startsWith(joined) ? 1 : 2;
    return entries
      .filter((item) => words.every((w) => item.keys.some((k) => k.includes(w))))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 8);
  }, [entries, lang, query]);

  const go = (page: "site" | "ticket" | "sites" | "tickets", id?: string) => {
    closeModal();
    navigate(page, id ? { id } : {});
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("搜索站点或工单")} maxWidthClass="max-w-lg">
      <SearchInput
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("输入站点名称、工单编号或设备序列号")}
        autoFocus
      />
      {!query.trim() ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => go("sites")}>
            <Sun className="h-3.5 w-3.5 text-emerald-600" />
            {t("站点档案")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => go("tickets")}>
            <ClipboardList className="h-3.5 w-3.5 text-emerald-600" />
            {t("工单管理")}
          </Button>
        </div>
      ) : matches.length === 0 ? (
        <EmptyState icon={<Search className="h-5 w-5" />} message={t("没有找到匹配的站点或工单")} />
      ) : (
        <div className="mt-2 divide-y divide-slate-100">
          <p className="sr-only" role="status">
            {t("找到 {0} 条结果", fmt(matches.length))}
          </p>
          {matches.map((item) => (
            <button
              key={`${item.type}-${item.id}`}
              type="button"
              onClick={() => go(item.type, item.id)}
              className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left transition-colors hover:bg-slate-50"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
                {item.type === "site" ? <Sun className="h-4 w-4" /> : <ClipboardList className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-slate-900">
                  {t(item.name)}
                </span>
                <span className="block truncate text-xs text-slate-500">
                  <span className="font-mono">{item.id}</span>
                  {item.description ? ` · ${t(item.description)}` : ""}
                </span>
              </span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
};
