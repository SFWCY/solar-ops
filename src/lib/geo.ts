import {
  buildStages,
  d,
  demoKits,
  makeService,
  serviceDays,
  today,
} from "@/data/seed";
import type {
  BadgeTone,
  ConstructionJob,
  ConstructionStageEntry,
  MapItem,
  OpsDatabase,
  Site,
  Ticket,
} from "@/types/ops";

export function coordinates(site: Site | null | undefined): site is Site & { lat: number; lng: number } {
  return Boolean(site && Number.isFinite(site.lat) && Number.isFinite(site.lng));
}

export function googleNavUrl(site: Site | null | undefined): string | null {
  if (!coordinates(site)) return null;
  const target = new URL("https://www.google.com/maps/dir/");
  target.search = new URLSearchParams({
    api: "1",
    destination: `${site.lat},${site.lng}`,
    travelmode: "driving",
    dir_action: "navigate",
  }).toString();
  return target.href;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const deltaLat = (b.lat - a.lat) * rad;
  const deltaLng = (b.lng - a.lng) * rad;
  const h =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(deltaLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function serviceInfo(site: Site | undefined): {
  label: string;
  shade: BadgeTone;
  remaining: number | null;
  progressPct: number;
} {
  if (!site?.service) return { label: "未登记", shade: "slate", remaining: null, progressPct: 0 };
  const days = serviceDays(today, site.service.end);
  const totalDays = Math.max(1, serviceDays(site.service.start, site.service.end));
  const elapsed = Math.max(0, Math.min(totalDays, totalDays - days));
  const progressPct = Math.round((elapsed / totalDays) * 100);
  const future = site.service.start > today;
  if (future) return { label: "待生效", shade: "slate", remaining: days, progressPct: 0 };
  if (days <= 0) return { label: "已到期", shade: "rose", remaining: days, progressPct: 100 };
  return {
    label: days <= 90 ? "90 天内到期" : "服务期内",
    shade: days <= 90 ? "amber" : "emerald",
    remaining: days,
    progressPct,
  };
}

export function isSafePhotoSrc(src: string | undefined | null): boolean {
  if (!src || typeof src !== "string") return false;
  return (
    /^\.\/photos\/[a-z0-9-]+\.jpg$/i.test(src) ||
    /^\.\/api\/photos\/[0-9a-f]{24}\.jpg$/i.test(src) ||
    /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src)
  );
}

export function isDemoPhotoSrc(src: string | undefined | null): boolean {
  return Boolean(src && /^\.\/photos\/[a-z0-9-]+\.jpg$/i.test(src));
}

export interface StagePhotoItem {
  src: string;
  evidence?: string;
  demo?: boolean;
}

export function collectStagePhotos(
  entry: ConstructionStageEntry | undefined,
  stageIdx?: number
): StagePhotoItem[] {
  if (!entry) return [];
  const items: StagePhotoItem[] = [];
  const seen = new Set<string>();
  const evidenceList =
    stageIdx !== undefined && buildStages[stageIdx] ? buildStages[stageIdx].evidence : entry.evidence || [];

  for (const ev of evidenceList) {
    for (const src of entry.evidencePhotos?.[ev] || []) {
      if (!isSafePhotoSrc(src)) continue;
      seen.add(src);
      items.push({ src, evidence: ev, demo: isDemoPhotoSrc(src) });
    }
  }
  for (const src of entry.photos || []) {
    if (!isSafePhotoSrc(src) || seen.has(src)) continue;
    seen.add(src);
    items.push({ src, demo: isDemoPhotoSrc(src) });
  }
  if (entry.sample && !seen.has("./photos/roof-install.jpg")) {
    items.push({ src: "./photos/roof-install.jpg", demo: true });
  }
  return items;
}

export function collectJobPhotoCount(job: ConstructionJob | undefined): number {
  if (!job) return 0;
  const docCount = Object.values(job.survey?.docPhotos || {}).filter((src) => isSafePhotoSrc(src)).length;
  const stageCount = (job.entries || []).reduce(
    (sum, entry) => sum + collectStagePhotos(entry, entry.stage).length,
    0
  );
  return docCount + stageCount;
}

export function formatRemainingTerm(
  days: number | null,
  t: (s: string, ...a: (string | number)[]) => string,
  fmt: (n: number) => string
): string {
  if (days === null) return t("未登记服务期");
  if (days <= 0) return t("已到期");
  if (days < 60) return t("剩余 {0} 天", fmt(days));
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  if (years > 0 && months > 0) {
    return t("剩余 {0} 年 {1} 个月", fmt(years), fmt(months));
  }
  if (years > 0) {
    return t("剩余 {0} 年", fmt(years));
  }
  return t("剩余 {0} 个月", fmt(Math.max(1, months)));
}

export function isOpenTicket(ticket: Ticket): boolean {
  return !["done", "cancelled"].includes(ticket.status);
}

export function isOverdueTicket(ticket: Ticket): boolean {
  return isOpenTicket(ticket) && Boolean(ticket.due) && ticket.due < today;
}

export function nearbyOrigin(
  db: OpsDatabase,
  params: Record<string, string>
): { name: string; lat: number; lng: number } | null {
  const anchor = db.sites.find((s) => s.id === params.near);
  if (coordinates(anchor)) return { name: anchor.name, lat: anchor.lat, lng: anchor.lng };
  if (params.lat && params.lng) {
    const lat = Number(params.lat);
    const lng = Number(params.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { name: "当前位置", lat, lng };
    }
  }
  return null;
}

export function computeMapItems(db: OpsDatabase, params: Record<string, string>): MapItem[] {
  const build = params.mode === "build";
  const service = params.mode === "service";

  if (build || service) {
    const projects = new Map<string, ConstructionJob>(db.construction.map((item) => [item.siteId, item]));
    return db.sites
      .filter((site) => coordinates(site) && (build ? projects.has(site.id) : site.state !== "待移交"))
      .map((site) => {
        const project = projects.get(site.id);
        const shade: BadgeTone = build
          ? buildStages[project!.stage]?.color || "slate"
          : serviceInfo(site).shade;
        return {
          site,
          tasks: [],
          distance: null,
          project,
          shade,
        };
      })
      .filter((item) =>
        build
          ? !params.phase || String(item.project?.stage) === params.phase
          : !params.term || item.shade === params.term
      );
  }

  const origin = nearbyOrigin(db, params);
  const permittedDays = ["0", "7", "30"].includes(params.when) ? Number(params.when) : 30;
  const radius = [5, 10, 30].includes(Number(params.radius)) ? Number(params.radius) : 10;
  const grouped = new Map<string, Ticket[]>();

  for (const ticket of db.tickets) {
    if (!isOpenTicket(ticket)) continue;
    if ((params.mode === "tasks" || params.k || origin) && (!ticket.due || ticket.due > d(permittedDays))) {
      continue;
    }
    if (params.k === "inspect" && !["定期巡检", "专项检查", "组件清洗"].includes(ticket.type)) continue;
    if (params.k === "repair" && !["故障维修", "设备更换"].includes(ticket.type)) continue;
    const list = grouped.get(ticket.siteId) || [];
    list.push(ticket);
    grouped.set(ticket.siteId, list);
  }

  const items: MapItem[] = db.sites
    .filter((site) => coordinates(site))
    .map((site) => ({
      site,
      tasks: grouped.get(site.id) || [],
      distance: origin ? distanceKm(origin, { lat: site.lat!, lng: site.lng! }) : null,
    }))
    .filter(
      (item) =>
        ((!params.k && params.mode !== "tasks" && !origin) || item.tasks.length > 0) &&
        (item.distance === null || item.distance <= radius)
    );

  if (origin) {
    items.sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
  }
  return items;
}

export function mapTone(tasks: Ticket[]): BadgeTone {
  if (tasks.some((item) => ["故障维修", "设备更换"].includes(item.type))) return "rose";
  return tasks.length ? "amber" : "emerald";
}

export { demoKits, makeService };
