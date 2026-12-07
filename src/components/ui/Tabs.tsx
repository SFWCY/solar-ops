import React from "react";
import { cn } from "@/lib/utils";

export interface TabItem {
  key: string;
  label: string;
  count?: number;
}

export const PillTabs: React.FC<{
  items: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  className?: string;
}> = ({ items, activeKey, onChange, className }) => (
  <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
    {items.map((item) => {
      const active = item.key === activeKey;
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => onChange(item.key)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors",
            active
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-transparent bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          )}
        >
          <span>{item.label}</span>
          {item.count !== undefined && (
            <span
              className={cn(
                "tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
              )}
            >
              {item.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const SegmentedTabs: React.FC<{
  items: TabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  className?: string;
}> = ({ items, activeKey, onChange, className }) => (
  <div
    className={cn(
      "inline-grid auto-cols-fr grid-flow-col gap-1 rounded-lg bg-slate-100 p-1",
      className
    )}
  >
    {items.map((item) => {
      const active = item.key === activeKey;
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => onChange(item.key)}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-all",
            active
              ? "bg-white text-slate-900 shadow-hairline"
              : "text-slate-600 hover:text-slate-900"
          )}
        >
          <span className="truncate">{item.label}</span>
          {item.count !== undefined && (
            <span
              className={cn(
                "tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                active ? "bg-emerald-50 text-emerald-700" : "bg-slate-200/70 text-slate-600"
              )}
            >
              {item.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);
