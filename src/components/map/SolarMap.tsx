import React, { useEffect, useRef } from "react";
import L from "leaflet";
import { buildStages } from "@/data/seed";
import { useI18n } from "@/i18n";
import { buildHashUrl, useRouter } from "@/router/hash-router";
import { coordinates, formatRemainingTerm, googleNavUrl, mapTone, serviceInfo } from "@/lib/geo";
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

type ClusterGroupWithZoom = L.LayerGroup & {
  zoomToShowLayer?: (layer: L.Layer, callback: () => void) => void;
};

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
  const clusterGroupRef = useRef<ClusterGroupWithZoom | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const lastMapClickSiteIdRef = useRef<string | null>(null);
  const currentFocusRef = useRef<string | undefined>(focusId);
  currentFocusRef.current = focusId;
  const initialFocusRef = useRef(focusId);
  initialFocusRef.current = focusId;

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
    const markersMap = new Map<string, L.Marker>();
    markersByIdRef.current = markersMap;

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

      const initialFocus = initialFocusRef.current;
      const focusItem = initialFocus
        ? items.find((item) => item.site.id === initialFocus)
        : undefined;
      if (focusItem && coordinates(focusItem.site)) {
        map.setView([focusItem.site.lat, focusItem.site.lng], 13, { animate: false });
      } else if (origin) {
        map.setView([origin.lat, origin.lng], 11, { animate: false });
      } else if (items.length) {
        const bounds = L.latLngBounds(
          items
            .filter((i) => coordinates(i.site))
            .map((i) => [i.site.lat!, i.site.lng!] as [number, number])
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
          markerClusterGroup?: (opts: Record<string, unknown>) => ClusterGroupWithZoom;
        }
      ).markerClusterGroup;

      const clusterGroup: ClusterGroupWithZoom = MarkerClusterFactory
        ? MarkerClusterFactory({
            maxClusterRadius: preview ? 54 : 46,
            spiderfyOnMaxZoom: true,
            showCoverageOnHover: false,
            zoomToBoundsOnClick: true,
            animate: false,
            iconCreateFunction(cluster: {
              getAllChildMarkers: () => L.Marker[];
              getChildCount: () => number;
            }) {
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
              const bubble = document.createElement("div");
              bubble.style.width = `${dim}px`;
              bubble.style.height = `${dim}px`;
              bubble.style.background = toneHex[priorityTone];
              bubble.style.borderRadius = "9999px";
              bubble.style.display = "grid";
              bubble.style.placeItems = "center";
              bubble.textContent = fmt(count);
              return L.divIcon({
                className: "solar-cluster",
                html: bubble.outerHTML,
                iconSize: [dim, dim],
              });
            },
          })
        : L.layerGroup();

      clusterGroupRef.current = clusterGroup;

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
          if (item.site.id !== currentFocusRef.current) {
            lastMapClickSiteIdRef.current = item.site.id;
          } else {
            lastMapClickSiteIdRef.current = null;
          }
          if (onSelectRef.current) {
            onSelectRef.current(item.site.id);
          }
        });

        const detailHref =
          mode === "build"
            ? buildHashUrl("buildjob", { id: item.site.id })
            : buildHashUrl("site", { id: item.site.id });
        const nearbyHref = buildHashUrl("map", { mode: "tasks", near: item.site.id });
        const svc = serviceInfo(item.site);
        const navHref = googleNavUrl(item.site);

        // Pure DOM popup construction with textContent to eliminate XSS risk
        const popupEl = document.createElement("div");
        popupEl.style.minWidth = "205px";

        const titleEl = document.createElement("div");
        titleEl.style.fontWeight = "600";
        titleEl.style.color = "#0f172a";
        titleEl.style.marginBottom = "2px";
        titleEl.textContent = t(item.site.name);
        popupEl.appendChild(titleEl);

        const metaEl = document.createElement("div");
        metaEl.style.fontSize = "11.5px";
        metaEl.style.color = "#64748b";
        metaEl.style.marginBottom = "6px";
        metaEl.textContent = `${item.site.id} · ${t(item.site.region)}${
          item.tasks.length ? ` · ${fmt(item.tasks.length)} ${t("项待办")}` : ""
        }`;
        popupEl.appendChild(metaEl);

        const statusLineEl = document.createElement("div");
        statusLineEl.style.fontSize = "11.5px";
        statusLineEl.style.marginBottom = "8px";
        statusLineEl.style.padding = "4px 7px";
        statusLineEl.style.borderRadius = "6px";
        statusLineEl.style.background = "#f8fafc";
        statusLineEl.style.border = "1px solid #e2e8f0";
        statusLineEl.style.color = "#334155";
        if (mode === "build" && item.project) {
          const stLabel = buildStages[item.project.stage]?.label || "未施工";
          statusLineEl.textContent = `${t("当前阶段")}：${t(stLabel)}`;
        } else if (item.site.service) {
          statusLineEl.textContent = `${t(svc.label)} · ${formatRemainingTerm(svc.remaining, t, fmt)}`;
        } else {
          statusLineEl.textContent = `${t("服务状态")}：${t(item.site.state)}`;
        }
        popupEl.appendChild(statusLineEl);

        const actionsEl = document.createElement("div");
        actionsEl.style.display = "flex";
        actionsEl.style.flexWrap = "wrap";
        actionsEl.style.alignItems = "center";
        actionsEl.style.gap = "8px";
        actionsEl.style.fontSize = "12px";
        actionsEl.style.fontWeight = "500";

        if (navHref) {
          const navBtn = document.createElement("a");
          navBtn.setAttribute("href", navHref);
          navBtn.setAttribute("target", "_blank");
          navBtn.setAttribute("rel", "noopener noreferrer");
          navBtn.style.display = "inline-flex";
          navBtn.style.alignItems = "center";
          navBtn.style.padding = "3px 8px";
          navBtn.style.borderRadius = "5px";
          navBtn.style.background = "#059669";
          navBtn.style.color = "#ffffff";
          navBtn.style.textDecoration = "none";
          navBtn.textContent = t("Google 导航");
          actionsEl.appendChild(navBtn);
        }

        const primaryHref = preview ? buildHashUrl("map", { focus: item.site.id }) : detailHref;
        const primaryLink = document.createElement("a");
        primaryLink.setAttribute("href", primaryHref);
        primaryLink.style.color = "#059669";
        primaryLink.style.textDecoration = "none";
        primaryLink.textContent = t(
          preview ? "地图查看" : mode === "build" ? "施工详情" : "站点详情"
        );
        primaryLink.addEventListener("click", (ev) => {
          ev.preventDefault();
          navigateRef.current(primaryHref);
        });

        const nearbyLink = document.createElement("a");
        nearbyLink.setAttribute("href", nearbyHref);
        nearbyLink.style.color = "#475569";
        nearbyLink.style.textDecoration = "none";
        nearbyLink.textContent = t("附近待办");
        nearbyLink.addEventListener("click", (ev) => {
          ev.preventDefault();
          navigateRef.current(nearbyHref);
        });

        actionsEl.appendChild(primaryLink);
        actionsEl.appendChild(nearbyLink);
        popupEl.appendChild(actionsEl);

        marker.bindPopup(popupEl);
        markersMap.set(item.site.id, marker);
        clusterGroup.addLayer(marker);
      }

      clusterGroup.addTo(map);
    })();

    return () => {
      active = false;
      window.clearTimeout(resizeTimer);
      clusterGroupRef.current = null;
      markersByIdRef.current = new Map();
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
  }, [items, mode, preview, origin?.lat, origin?.lng, radiusKm, t, fmt]);

  useEffect(() => {
    if (!focusId) {
      lastMapClickSiteIdRef.current = null;
      mapRef.current?.closePopup();
      return;
    }
    if (focusId === lastMapClickSiteIdRef.current) {
      lastMapClickSiteIdRef.current = null;
      return;
    }
    const marker = markersByIdRef.current.get(focusId);
    const map = mapRef.current;
    if (!marker || !map) return;

    const cluster = clusterGroupRef.current;
    if (cluster?.zoomToShowLayer) {
      cluster.zoomToShowLayer(marker, () => {
        marker.openPopup();
      });
    } else {
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 13));
      marker.openPopup();
    }
  }, [focusId]);

  return (
    <div
      ref={containerRef}
      aria-label={t(preview ? "站点地图预览" : "运维地图")}
      className={className}
    />
  );
};
