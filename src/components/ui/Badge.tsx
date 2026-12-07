import React from "react";
import type { BadgeTone, Priority, TicketStatus } from "@/types/ops";
import { priorityColors, statusColors, statusLabels } from "@/data/seed";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

const toneStyles: Record<BadgeTone, { pill: string; dot: string }> = {
  emerald: {
    pill: "border-emerald-200/80 bg-emerald-50 text-emerald-700",
    dot: "bg-emerald-500",
  },
  sky: {
    pill: "border-sky-200/80 bg-sky-50 text-sky-700",
    dot: "bg-sky-500",
  },
  amber: {
    pill: "border-amber-200/80 bg-amber-50 text-amber-800",
    dot: "bg-amber-500",
  },
  rose: {
    pill: "border-rose-200/80 bg-rose-50 text-rose-700",
    dot: "bg-rose-500",
  },
  violet: {
    pill: "border-violet-200/80 bg-violet-50 text-violet-700",
    dot: "bg-violet-500",
  },
  teal: {
    pill: "border-teal-200/80 bg-teal-50 text-teal-700",
    dot: "bg-teal-500",
  },
  slate: {
    pill: "border-slate-200 bg-slate-100/90 text-slate-700",
    dot: "bg-slate-400",
  },
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ tone = "slate", dot = true, className, children }) => {
  const styles = toneStyles[tone] || toneStyles.slate;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] font-medium leading-tight",
        styles.pill,
        className
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", styles.dot)} />}
      {children}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: TicketStatus }> = ({ status }) => {
  const { t } = useI18n();
  return <Badge tone={statusColors[status]}>{t(statusLabels[status])}</Badge>;
};

export const PriorityBadge: React.FC<{ priority: Priority }> = ({ priority }) => {
  const { t } = useI18n();
  return (
    <Badge tone={priorityColors[priority]} dot={priority !== "普通"}>
      {t(priority)}
    </Badge>
  );
};
