import React, { useMemo, useState } from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { Check, ChevronsUpDown, MapPin } from "lucide-react";
import type { Site } from "@/types/ops";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { SearchInput } from "./Input";

export const SiteCombobox: React.FC<{
  sites: Site[];
  value: string;
  onChange: (siteId: string) => void;
  placeholder?: string;
  allowAll?: boolean;
  allLabel?: string;
}> = ({ sites, value, onChange, placeholder, allowAll = false, allLabel }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const selectedSite = useMemo(() => sites.find((s) => s.id === value), [sites, value]);
  const resolvedAllLabel = allLabel || t("全部站点");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sites.slice(0, 40);
    return sites
      .filter((s) =>
        [s.id, s.name, s.region, s.contact].some((v) =>
          [v, t(v || "")].some((text) => String(text || "").toLowerCase().includes(q))
        )
      )
      .slice(0, 50);
  }, [sites, query, t]);

  const showAllOption =
    allowAll && (!query.trim() || resolvedAllLabel.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 text-left text-[13px] text-slate-900 shadow-hairline transition-colors hover:bg-slate-50 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
        >
          <span className="flex min-w-0 items-center gap-2 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            {selectedSite ? (
              <span className="truncate">
                <span className="mr-1.5 font-mono text-xs text-slate-500">{selectedSite.id}</span>
                <span>{t(selectedSite.name)}</span>
              </span>
            ) : allowAll && value === "" ? (
              <span className="truncate font-medium text-slate-700">{resolvedAllLabel}</span>
            ) : (
              <span className="text-slate-400">{placeholder || t("输入站点编号或从建议中选择")}</span>
            )}
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="start"
          sideOffset={4}
          className="z-[2000] w-[min(440px,calc(100vw-32px))] rounded-lg border border-slate-200 bg-white p-2 shadow-float"
        >
          <SearchInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("输入关键字搜索...")}
            autoFocus
          />
          <div className="thin-scroll mt-2 max-h-60 overflow-y-auto">
            {showAllOption && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-emerald-50",
                  value === "" && "bg-emerald-50 font-medium text-emerald-900"
                )}
              >
                <span>{resolvedAllLabel}</span>
                {value === "" && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
              </button>
            )}
            {filtered.length === 0 && !showAllOption ? (
              <p className="py-6 text-center text-xs text-slate-500">{t("暂无匹配站点")}</p>
            ) : (
              filtered.map((site) => {
                const active = site.id === value;
                return (
                  <button
                    key={site.id}
                    type="button"
                    onClick={() => {
                      onChange(site.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-emerald-50",
                      active && "bg-emerald-50 text-emerald-900"
                    )}
                  >
                    <span className="min-w-0 truncate">
                      <span className="mr-2 font-mono text-xs text-slate-500">{site.id}</span>
                      <span className="font-medium text-slate-900">{t(site.name)}</span>
                      <span className="ml-1.5 text-xs text-slate-500">{t(site.region)}</span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />}
                  </button>
                );
              })
            )}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
};
