import React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const Checkbox: React.FC<{
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  ariaLabel?: string;
  id?: string;
  className?: string;
}> = ({ checked, onCheckedChange, ariaLabel, id, className }) => (
  <CheckboxPrimitive.Root
    id={id}
    aria-label={ariaLabel}
    checked={checked}
    onCheckedChange={(val) => onCheckedChange(val === true)}
    className={cn(
      "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-300 bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 data-[state=checked]:border-emerald-600 data-[state=checked]:bg-emerald-600 data-[state=checked]:text-white",
      className
    )}
  >
    <CheckboxPrimitive.Indicator>
      <Check className="h-3 w-3 stroke-[2.5]" />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
);
