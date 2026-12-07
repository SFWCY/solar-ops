import React, { useMemo, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Download, Maximize2, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { isSafePhotoSrc } from "@/lib/geo";
import { cn } from "@/lib/utils";

export interface PhotoItem {
  src: string;
  caption?: string;
}

export const PhotoGallery: React.FC<{
  photos: (string | PhotoItem)[];
  thumbClassName?: string;
  className?: string;
  downloadPrefix?: string;
}> = ({
  photos,
  thumbClassName = "h-20 w-24",
  className,
  downloadPrefix = "现场照片",
}) => {
  const { t } = useI18n();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const safeItems = useMemo<PhotoItem[]>(
    () =>
      photos
        .map((p) => (typeof p === "string" ? { src: p } : p))
        .filter((item) => isSafePhotoSrc(item.src)),
    [photos]
  );

  if (safeItems.length === 0) return null;

  const activeItem = activeIndex !== null ? safeItems[activeIndex] : null;

  return (
    <>
      <div className={cn("flex flex-wrap gap-2", className)}>
        {safeItems.map((item, idx) => (
          <button
            key={`${idx}-${item.src.slice(0, 32)}`}
            type="button"
            onClick={() => setActiveIndex(idx)}
            title={t("点击照片查看大图")}
            className={cn(
              "group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-left transition-all hover:border-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40",
              thumbClassName
            )}
          >
            <img
              src={item.src}
              alt={item.caption || t("现场照片 {0}", idx + 1)}
              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              loading="lazy"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-slate-900/0 transition-colors group-hover:bg-slate-900/20">
              <Maximize2 className="h-4 w-4 text-white opacity-0 drop-shadow transition-opacity group-hover:opacity-100" />
            </span>
            {item.caption && (
              <span className="absolute inset-x-0 bottom-0 truncate bg-slate-900/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
                {item.caption}
              </span>
            )}
          </button>
        ))}
      </div>

      <DialogPrimitive.Root
        open={activeIndex !== null}
        onOpenChange={(open) => {
          if (!open) setActiveIndex(null);
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[2100] bg-slate-950/85 backdrop-blur-sm" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-[2110] flex max-h-[92dvh] w-[min(920px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-slate-700/70 bg-slate-900 text-white shadow-2xl focus:outline-none"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
              <DialogPrimitive.Title className="truncate text-sm font-medium text-slate-100">
                {activeItem?.caption || t("现场照片 {0}", (activeIndex ?? 0) + 1)}
                <span className="tabular-nums ml-2 text-xs text-slate-400">
                  {(activeIndex ?? 0) + 1} / {safeItems.length}
                </span>
              </DialogPrimitive.Title>
              <div className="flex items-center gap-2">
                {activeItem && (
                  <a
                    href={activeItem.src}
                    download={`${downloadPrefix}-${(activeIndex ?? 0) + 1}.jpg`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("查看原图")}
                  </a>
                )}
                <DialogPrimitive.Close
                  aria-label={t("关闭")}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </DialogPrimitive.Close>
              </div>
            </div>

            <div className="relative flex min-h-[300px] items-center justify-center bg-black/50 p-4">
              {activeItem && (
                <img
                  src={activeItem.src}
                  alt={activeItem.caption || t("现场照片 {0}", (activeIndex ?? 0) + 1)}
                  className="max-h-[74dvh] max-w-full rounded-md object-contain"
                />
              )}

              {safeItems.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label={t("上一页")}
                    onClick={() =>
                      setActiveIndex((prev) =>
                        prev === null ? 0 : (prev - 1 + safeItems.length) % safeItems.length
                      )
                    }
                    className="absolute left-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-800"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("下一页")}
                    onClick={() =>
                      setActiveIndex((prev) =>
                        prev === null ? 0 : (prev + 1) % safeItems.length
                      )
                    }
                    className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-slate-800"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
};
