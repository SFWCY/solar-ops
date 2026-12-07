import React, { useEffect, useRef } from "react";
import L from "leaflet";
import { useI18n } from "@/i18n";
import { buildHashUrl, useRouter } from "@/router/hash-router";
import { coordinates, mapTone, serviceInfo } from "@/lib/geo";
import type { BadgeTone, MapItem } from "@/types/ops";

// Ensure global L is set before loading leaflet.markercluster
if (typeof window !== "undefined") {
  (window as unknown as { L: typeof L }).L = L;
}

const toneHex: Record<BadgeTone, string> = {
  emerald: "#059669",
  sky: "#0284c7",
  amber: "#d97706",
  rose: "#e11d48",
  violet: "#7c3aed",
  teal: "#0d9488",
  slate: "#64748b",
};

interface SolarMapProps {
  items: MapItem[];
  mode: string;
  preview?: boolean;
  focusId?: string;
  origin?: { name: string; lat: number; lng: number } | null;
  radiusKm?: number;
  className?: string;
  onSelectSite?: (siteId: string) => void;
}

export const SolarMap: React.FC<SolarMapProps> = ({
  items,
  mode,
  preview = false,
  focusId,
  origin,
  radiusKm = 10,
  className = "h-[460px] w-full",
  onSelectSite,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const { t, fmt } = useI18n();
  const { navigateHref } = useRouter();

  const onSelectRef = useRef(onSelectSite);
  onSelectRef.current = onSelectSite;
  const navigateRef = useRef(navigateHref);
  navigateRef.current = navigateHref;

  useEffect(() => {
    let active = true;
    const node = containerRef.current;
    if (!node) return;

    let mapInstance: L.Map | null = null;
    let resizeTimer: number | undefined;

    (async () => {
      await import("leaflet.markercluster");
      if (!active || !node.isConnected) return;

      const map = L.map(node, {
        scrollWheelZoom: !preview,
        zoomControl: !preview,
        attributionControl: true,
        maxZoom: 18,
      });
      mapInstance = map;
      mapRef.current = map;
      map.attributionControl.setPrefix(false);

      const basemap = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 18,
        className: "solar-basemap-tiles",
        referrerPolicy: "strict-origin-when-cross-origin",
      });
      basemap.addTo(map);
      resizeTimer = window.setTimeout(() => {
        if (active) map.invalidateSize();
      }, 150);

      const focusItem = focusId ? items.find((item) => item.site.id === focusId) : undefined;
      if (focusItem && coordinates(focusItem.site)) {
        map.setView([focusItem.site.lat, focusItem.site.lng], 13, { animate: false });
      } else if (origin) {
        map.setView([origin.lat, origin.lng], 11, { animate: false });
      } else if (items.length) {
        const bounds = L.latLngBounds(
          items.filter((i) => coordinates(i.site)).map((i) => [i.site.lat!, i.site.lng!] as [number, number])
        );
        if (bounds.isValid()) {
          map.fitBounds(bounds, { padding: [28, 28], maxZoom: preview ? 8 : 13, animate: false });
        } else {
          map.setView([14.5, 100.2], 6, { animate: false });
        }
      } else {
        map.setView([14.5, 100.2], 6, { animate: false });
      }

      if (origin) {
        L.circle([origin.lat, origin.lng], {
          radius: radiusKm * 1000,
          color: "#059669",
          weight: 1.5,
          fillColor: "#059669",
          fillOpacity: 0.08,
        }).addTo(map);
      }

      const MarkerClusterFactory = (
        L as unknown as {
          markerClusterGroup?: (opts: Record<string, unknown>) => L.LayerGroup;
        }
      ).markerClusterGroup;

      const clusterGroup = MarkerClusterFactory
        ? MarkerClusterFactory({
            maxClusterRadius: preview ? 54 : 46,
            spiderfyOnMaxZoom: true,
            showCoverageOnHover: false,
            zoomToBoundsOnClick: true,
            animate: false,
            iconCreateFunction(cluster: { getAllChildMarkers: () => L.Marker[]; getChildCount: () => number }) {
              const children = cluster.getAllChildMarkers();
              const counts: Record<BadgeTone, number> = {
                rose: 0,
                amber: 0,
                violet: 0,
                sky: 0,
                teal: 0,
                emerald: 0,
                slate: 0,
              };
              for (const m of children) {
                const tone = ((m.options as { tone?: BadgeTone }).tone || "emerald") as BadgeTone;
                counts[tone] = (counts[tone] || 0) + 1;
              }
              const priorityTone: BadgeTone =
                counts.rose > 0
                  ? "rose"
                  : counts.amber > 0
                    ? "amber"
                    : counts.violet > 0
                      ? "violet"
                      : counts.sky > 0
                        ? "sky"
                        : counts.teal > 0
                          ? "teal"
                          : counts.emerald > 0
                            ? "emerald"
                            : "slate";
              const count = cluster.getChildCount();
              const dim = count >= 100 ? 38 : count >= 10 ? 32 : 28;
              return L.divIcon({
                className: "solar-cluster",
                html: `<div style="width:${dim}px;height:${dim}px;background:${toneHex[priorityTone]};border-radius:9999px;display:grid;place-items:center;">${fmt(count)}</div>`,
                iconSize: [dim, dim],
              });
            },
          })
        : L.layerGroup();

      for (const item of items) {
        if (!coordinates(item.site)) continue;
        const tone: BadgeTone = item.shade || mapTone(item.tasks);
        const marker = L.marker([item.site.lat, item.site.lng], {
          icon: L.divIcon({
            className: `solar-pin solar-pin--${tone}`,
            html: item.tasks.length ? String(item.tasks.length) : "",
            iconSize: [item.tasks.length ? 22 : 16, item.tasks.length ? 22 : 16],
          }),
          title: t(item.site.name),
          alt: t(item.site.name),
          ...({ tone } as Record<string, unknown>),
        });

        marker.on("click", () => {
          if (onSelectRef.current) {
            onSelectRef.current(item.site.id);
          }
        });

        const detailHref =
          mode === "build"
            ? buildHashUrl("buildjob", { id: item.site.id })
            : buildHashUrl("site", { id: item.site.id });
        const nearbyHref = buildHashUrl("map", { mode: "tasks", near: item.site.id });
        const svc = mode === "service" ? serviceInfo(item.site) : null;

        const popupEl = document.createElement("div");
        popupEl.innerHTML = `
          <div style="min-width:170px">
            <div style="font-weight:600;color:#0f172a;margin-bottom:2px">${t(item.site.name)}</div>
            <div style="font-size:11.5px;color:#64748b;margin-bottom:6px">${item.site.id} · ${t(item.site.region)}${
              item.tasks.length ? ` · ${fmt(item.tasks.length)} ${t("项待办")}` : ""
            }</div>
            ${svc ? `<div style="font-size:11.5px;margin-bottom:6px;color:#475569">${t(svc.label)}</div>` : ""}
            <div style="display:flex;gap:10px;font-size:12px;font-weight:500">
              <a href="${preview ? buildHashUrl("map", { focus: item.site.id }) : detailHref}" data-map-nav="1" style="color:#059669;text-decoration:none">${t(
                preview ? "地图查看" : mode === "build" ? "施工详情" : "站点详情"
              )}</a>
              <a href="${nearbyHref}" data-map-nav="1" style="color:#475569;text-decoration:none">${t("附近待办")}</a>
            </div>
          </div>
        `;
        popupEl.querySelectorAll("a[data-map-nav]").forEach((anchor) => {
          anchor.addEventListener("click", (ev) => {
            ev.preventDefault();
            const href = anchor.getAttribute("href");
            if (href) navigateRef.current(href);
          });
        });

        marker.bindPopup(popupEl);
        clusterGroup.addLayer(marker);
      }

      clusterGroup.addTo(map);
    })();

    return () => {
      active = false;
      window.clearTimeout(resizeTimer);
      if (mapInstance) {
        try {
          mapInstance.stop();
          mapInstance.off();
          mapInstance.remove();
        } catch {
          // ignore cleanup failures
        }
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, mode, preview, focusId, origin?.lat, origin?.lng, radiusKm, t, fmt]);

  return (
    <div
      ref={containerRef}
      aria-label={t(preview ? "站点地图预览" : "运维地图")}
      className={className}
    />
  );
};
