import React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "secondary", size = "md", type = "button", ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50",
          variant === "primary" &&
            "bg-emerald-600 text-white shadow-hairline hover:bg-emerald-700 active:bg-emerald-800",
          variant === "secondary" &&
            "border border-slate-200 bg-white text-slate-700 shadow-hairline hover:bg-slate-50 hover:text-slate-900",
          variant === "subtle" &&
            "border border-emerald-200/80 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/80",
          variant === "ghost" && "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
          variant === "danger" &&
            "border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 hover:text-rose-700",
          size === "sm" && "h-8 px-2.5 text-xs",
          size === "md" && "h-9 px-3.5 text-[13px]",
          size === "lg" && "h-11 px-4 text-sm",
          size === "icon" && "h-9 w-9 p-0",
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
