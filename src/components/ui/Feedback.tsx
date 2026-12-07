import React from "react";
import { CheckCircle2, Info } from "lucide-react";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  message: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, message, action, className }) => (
  <div className={cn("flex flex-col items-center justify-center gap-2.5 px-4 py-8 text-center", className)}>
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
      {icon || <Info className="h-5 w-5" />}
    </div>
    <p className="text-[13px] text-slate-500">{message}</p>
    {action}
  </div>
);

export const Callout: React.FC<{
  tone?: "info" | "warn";
  children: React.ReactNode;
  className?: string;
}> = ({ tone = "info", children, className }) => (
  <div
    className={cn(
      "rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed",
      tone === "warn"
        ? "border-amber-200 bg-amber-50/90 text-amber-900"
        : "border-emerald-200 bg-emerald-50/80 text-emerald-900",
      className
    )}
  >
    {children}
  </div>
);

export const Toaster: React.FC = () => {
  const { toastMessage } = useOps();
  if (!toastMessage) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[2200] flex max-w-sm items-center gap-2 rounded-lg border border-slate-800 bg-slate-900 px-4 py-2.5 text-[13px] font-medium text-white shadow-float"
    >
      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
      <span>{toastMessage.text}</span>
    </div>
  );
};
