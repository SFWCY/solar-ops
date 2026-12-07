import React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@/lib/utils";

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

export const DropdownMenuContent: React.FC<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
> = ({ className, sideOffset = 6, ...props }) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      sideOffset={sideOffset}
      className={cn(
        "z-[1500] min-w-[180px] rounded-lg border border-slate-200 bg-white p-1 text-slate-900 shadow-float",
        className
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
);

export const DropdownMenuItem: React.FC<
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & { danger?: boolean }
> = ({ className, danger, ...props }) => (
  <DropdownMenuPrimitive.Item
    className={cn(
      "flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium outline-none transition-colors data-[highlighted]:bg-slate-100",
      danger ? "text-rose-600 data-[highlighted]:bg-rose-50" : "text-slate-700",
      className
    )}
    {...props}
  />
);

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export const PopoverContent: React.FC<
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
> = ({ className, sideOffset = 8, ...props }) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      sideOffset={sideOffset}
      className={cn(
        "z-[1500] w-80 rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-float focus:outline-none",
        className
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
);
