import React from "react";
import { cn } from "@/lib/utils";

export const Card: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div
    className={cn(
      "min-w-0 rounded-lg border border-slate-200/90 bg-white shadow-hairline",
      className
    )}
    {...props}
  >
    {children}
  </div>
);

export const CardHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, actions, className }) => (
  <div
    className={cn(
      "flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3",
      className
    )}
  >
    <div className="min-w-0">
      <h2 className="truncate text-sm font-semibold text-slate-900">{title}</h2>
      {subtitle && <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
  </div>
);

export const PageHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, meta, actions, className }) => (
  <div
    className={cn(
      "mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between",
      className
    )}
  >
    <div className="min-w-0">
      {meta && <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">{meta}</div>}
      <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {subtitle && <p className="mt-1 text-[13px] text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
