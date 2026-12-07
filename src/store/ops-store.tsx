import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  d,
  dayShift,
  defaultChecks,
  migrateLifecycle,
  now,
  seedData,
  statusLabels,
  today,
} from "@/data/seed";
import { useI18n } from "@/i18n";
import { isOverdueTicket } from "@/lib/geo";
import type {
  OpsDatabase,
  Plan,
  PlatformUser,
  ReminderItem,
  Site,
  Sku,
  Ticket,
  TicketStatus,
  WorkDraft,
} from "@/types/ops";

export type SyncStatus = "synced" | "syncing" | "offline" | "conflict";

export type ModalState =
  | { type: "none" }
  | { type: "global-search" }
  | { type: "alerts" }
  | { type: "demo-info" }
  | { type: "account" }
  | { type: "change-password" }
  | { type: "more-menu" }
  | { type: "ticket-drawer"; ticketId: string }
  | { type: "ticket-form"; siteId?: string; parentId?: string }
  | { type: "assign"; ticketIds: string[] }
  | { type: "work"; ticketId: string }
  | { type: "review-ticket"; ticketId: string }
  | { type: "reason"; ticketId: string; target: TicketStatus }
  | { type: "site-form"; siteId?: string }
  | { type: "site-import" }
  | { type: "equipment"; siteId: string; index?: number; replacement?: boolean }
  | { type: "part" }
  | { type: "plan"; planId?: string }
  | { type: "template"; templateId?: string }
  | { type: "build-survey"; siteId?: string }
  | { type: "build-stage"; siteId: string; stageIndex: number }
  | { type: "build-handoff"; siteId: string }
  | { type: "service-edit"; siteId: string }
  | { type: "sku-form"; skuId?: string }
  | { type: "stock-receive"; skuId?: string }
  | { type: "stock-issue"; date: string; team: string };

export interface ToastMessage {
  id: number;
  text: string;
}

export function getAccountName(): string | undefined {
  return document.querySelector('meta[name="solar-account"]')?.getAttribute("content") || undefined;
}

export function getAccountRole(): "admin" | "dispatcher" | "field" {
  const raw = document.querySelector('meta[name="solar-role"]')?.getAttribute("content");
  if (raw === "admin" || raw === "dispatcher" || raw === "field") return raw;
  return "admin";
}

export function getCsrfToken(): string | undefined {
  return document.querySelector('meta[name="solar-csrf"]')?.getAttribute("content") || undefined;
}

export function apiUrl(path: string): string {
  if (typeof window === "undefined") return path;
  const p = window.location.pathname;
  const base = p.endsWith("/mobile")
    ? p.slice(0, -"/mobile".length) + "/"
    : p.endsWith("/")
      ? p
      : p.replace(/[^/]*$/, "");
  return base + path.replace(/^\.?\//, "");
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const method = (init.method || "GET").toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }
  return fetch(apiUrl(path), {
    credentials: "same-origin",
    ...init,
    headers,
  });
}

export function getStorageKey(accountName?: string): string {
  return accountName ? `rixun-demo-v1:${accountName}` : "rixun-demo-v1";
}

function loadDatabase(storageKey: string): OpsDatabase {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) return migrateLifecycle(JSON.parse(raw) as OpsDatabase);
  } catch {
    // fallback to seed
  }
  return seedData();
}

export function nextId(records: { id: string }[], prefix: string, floor = 0, width = 2): string {
  const max = records.reduce((best, item) => {
    if (!item.id.startsWith(prefix)) return best;
    const suffix = item.id.slice(prefix.length);
    return /^\d+$/.test(suffix) && suffix.length <= 12 ? Math.max(best, Number(suffix)) : best;
  }, floor);
  return prefix + String(max + 1).padStart(width, "0");
}

export function appendLog(ticket: Ticket, label: string) {
  ticket.log = [{ label, at: now() }, ...(ticket.log || [])];
}

export function applyTicketStatus(
  next: OpsDatabase,
  ticket: Ticket,
  target: TicketStatus,
  reason = ""
) {
  const statusWas = ticket.status;
  if (target === "paused") ticket.resumeStatus = statusWas;
  ticket.status = target;
  if (target === "done") {
    ticket.completed = today;
    const plan = next.plans.find((entry) => entry.id === ticket.planId);
    if (plan && plan.date === ticket.occurrence) {
      plan.date = dayShift(plan.mode === "固定周期" ? ticket.occurrence! : today, plan.cycle);
    }
  } else if (statusWas === "done") {
    ticket.completed = "";
  }
  appendLog(
    ticket,
    `${statusLabels[statusWas]} → ${statusLabels[target]}${reason ? " · " + reason : ""}`
  );
}

async function encodeCanvasJpeg(
  image: HTMLImageElement,
  maxEdge: number,
  quality: number
): Promise<Blob> {
  const ratio = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("有照片无法读取，请改用 JPG 或 PNG。"))),
      "image/jpeg",
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("有照片无法读取，请改用 JPG 或 PNG。"));
    reader.readAsDataURL(blob);
  });
}

export async function compressJpegBlob(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) {
    throw new Error("请选择 15 MB 以内的图片。");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    let blob = await encodeCanvasJpeg(image, 1280, 0.72);
    if (blob.size > 260 * 1024) {
      blob = await encodeCanvasJpeg(image, 1024, 0.58);
    }
    const dataUrl = await blobToDataUrl(blob);
    return { blob, dataUrl };
  } catch (err) {
    if (err instanceof Error && err.message) throw err;
    throw new Error("有照片无法读取，请改用 JPG 或 PNG。");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressJpeg(file: File): Promise<string> {
  const { dataUrl } = await compressJpegBlob(file);
  return dataUrl;
}

export async function uploadCompressedPhoto(file: File): Promise<string> {
  const { blob, dataUrl } = await compressJpegBlob(file);
  if (!getAccountName() || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return dataUrl;
  }
  const res = await apiFetch("api/photos", {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || "照片上传失败，请稍后重试。");
  }
  const payload = (await res.json()) as { url: string };
  return payload.url;
}

export function computeStockBalance(db: OpsDatabase): Map<string, number> {
  const quantities = new Map<string, number>(db.skus.map((sku) => [sku.id, 0]));
  for (const movement of db.stockMoves) {
    const sign = movement.type === "出库" ? -1 : 1;
    for (const { sku, qty } of movement.lines) {
      quantities.set(sku, (quantities.get(sku) || 0) + sign * qty);
    }
  }
  return quantities;
}

export function computeStockAlerts(db: OpsDatabase): Sku[] {
  const balance = computeStockBalance(db);
  return db.skus.filter((sku) => (balance.get(sku.id) || 0) < sku.min);
}

export function computeReminders(db: OpsDatabase): ReminderItem[] {
  const late: ReminderItem[] = db.tickets.filter(isOverdueTicket).map((ticket) => ({
    id: `late-${ticket.id}`,
    label: ticket.title,
    description: `工单逾期 · ${ticket.due}`,
    href: `#/ticket?id=${encodeURIComponent(ticket.id)}`,
    tone: "rose",
    badge: "逾期",
  }));

  const plans: ReminderItem[] = db.plans
    .filter((plan) => plan.active && plan.date <= d(14))
    .map((plan) => ({
      id: `plan-${plan.id}`,
      label: plan.name,
      description: `${
        plan.date < today
          ? "巡检计划逾期"
          : plan.date <= d(1)
            ? "提醒执行"
            : plan.date <= d(7)
              ? "提醒排期"
              : "近期计划"
      } · ${plan.date}`,
      href: "#/plans",
      tone: "amber",
      badge: "巡检",
    }));

  const devices: ReminderItem[] = db.sites.flatMap((site) =>
    site.equipment
      .filter((device) => device.warranty && device.warranty >= d(-30) && device.warranty <= d(30))
      .map((device, idx) => ({
        id: `dev-${site.id}-${idx}`,
        label: site.name,
        description: `${device.warranty < today ? "质保已到期" : "质保即将到期"} · ${device.warranty}`,
        href: `#/site?id=${encodeURIComponent(site.id)}`,
        tone: "sky" as const,
        badge: "质保",
      }))
  );

  const stock: ReminderItem[] = computeStockAlerts(db).map((sku) => ({
    id: `sku-${sku.id}`,
    label: sku.model,
    description: "现存库存低于下限",
    href: "#/warehouse?tab=stock",
    tone: "rose",
    badge: "库存",
  }));

  return [...late, ...stock, ...plans, ...devices];
}

interface OpsContextValue {
  db: OpsDatabase;
  accountName?: string;
  currentUser: PlatformUser | null;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  refreshFromServer: (silent?: boolean) => Promise<void>;
  tech: string;
  setTech: (next: string) => void;
  online: boolean;
  modal: ModalState;
  setModal: (next: ModalState) => void;
  closeModal: () => void;
  toastMessage: ToastMessage | null;
  showToast: (text: string) => void;
  saveChange: <T>(mutator: (draft: OpsDatabase) => T) => T;
  getSite: (id: string | undefined) => Site | undefined;
  getTicket: (id: string | undefined) => Ticket | undefined;
  getPlan: (id: string | undefined) => Plan | undefined;
  getBuild: (siteId: string | undefined) => OpsDatabase["construction"][number] | undefined;
  getDraft: (ticketId: string) => WorkDraft | null;
  writeDraft: (ticketId: string, draft: WorkDraft) => void;
  clearDraft: (ticketId: string) => void;
  transitionTicket: (ticketId: string, target: TicketStatus, reason?: string) => void;
  generatePlans: (manual?: boolean) => void;
  reminders: ReminderItem[];
  stockAlerts: Sku[];
  stockBalance: Map<string, number>;
  bulkSelection: Set<string>;
  toggleBulkTicket: (ticketId: string, checked: boolean) => void;
  clearBulkSelection: () => void;
  logout: (phonePage: boolean) => void;
}

const OpsContext = createContext<OpsContextValue | null>(null);

export const OpsProvider: React.FC<{ phonePage: boolean; children: React.ReactNode }> = ({
  phonePage: _phonePage,
  children,
}) => {
  const { lang, t } = useI18n();
  const accountName = useMemo(() => getAccountName(), []);
  const storageKey = useMemo(() => getStorageKey(accountName), [accountName]);

  const [db, setDb] = useState<OpsDatabase>(() => loadDatabase(storageKey));
  const [tech, setTechState] = useState<string>(() => {
    try {
      return localStorage.getItem("rixun-tech") || "阿南";
    } catch {
      return "阿南";
    }
  });
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );
  const [currentUser, setCurrentUser] = useState<PlatformUser | null>(() =>
    accountName
      ? {
          username: accountName,
          displayName: accountName,
          role: getAccountRole(),
          team: "",
          active: true,
          createdAt: 0,
        }
      : null
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : accountName ? "syncing" : "synced"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState>({ type: "none" });
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(null);
  const [bulkSelection, setBulkSelection] = useState<Set<string>>(() => new Set());

  const dbRef = useRef<OpsDatabase>(db);
  const serverVersionRef = useRef<number>(0);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const draftMemoryRef = useRef<Record<string, WorkDraft>>({});
  const toastTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    dbRef.current = db;
  }, [db]);

  const showToast = useCallback(
    (text: string) => {
      const translated = t(text);
      setToastMessage({ id: Date.now(), text: translated });
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => {
        setToastMessage(null);
      }, 3800);
    },
    [t]
  );

  const closeModal = useCallback(() => setModal({ type: "none" }), []);

  const setTech = useCallback((next: string) => {
    setTechState(next);
    try {
      localStorage.setItem("rixun-tech", next);
    } catch {
      // ignore
    }
  }, []);

  const applyRemoteDb = useCallback(
    (remoteDb: OpsDatabase, version: number, updatedAt?: number) => {
      const normalized = migrateLifecycle(remoteDb);
      serverVersionRef.current = version;
      dbRef.current = normalized;
      setDb(normalized);
      try {
        localStorage.setItem(storageKey, JSON.stringify(normalized));
      } catch {
        // ignore quota errors on local mirror
      }
      if (updatedAt) setLastSyncedAt(updatedAt * 1000);
      else setLastSyncedAt(Date.now());
    },
    [storageKey]
  );

  const enqueueServerPush = useCallback(
    (snapshot: OpsDatabase) => {
      if (!accountName) return;
      saveChainRef.current = saveChainRef.current
        .catch(() => undefined)
        .then(async () => {
          if (typeof navigator !== "undefined" && !navigator.onLine) {
            setSyncStatus("offline");
            return;
          }
          setSyncStatus("syncing");
          const res = await apiFetch("api/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ baseVersion: serverVersionRef.current, db: snapshot }),
          });
          if (res.ok) {
            const payload = (await res.json()) as { version: number; updatedAt: number };
            serverVersionRef.current = payload.version;
            setLastSyncedAt((payload.updatedAt || Math.floor(Date.now() / 1000)) * 1000);
            setSyncStatus("synced");
            return;
          }
          if (res.status === 409) {
            const conflict = (await res.json()) as {
              version: number;
              updatedAt?: number;
              db?: OpsDatabase;
            };
            if (conflict.db) {
              applyRemoteDb(conflict.db, conflict.version, conflict.updatedAt);
            }
            setSyncStatus("conflict");
            showToast("其他设备已更新数据，已同步最新版本，请核对后重试。");
            return;
          }
          setSyncStatus("offline");
        });
    },
    [accountName, applyRemoteDb, showToast]
  );

  const hydratedRef = useRef(false);
  const modalTypeRef = useRef(modal.type);
  useEffect(() => {
    modalTypeRef.current = modal.type;
  }, [modal.type]);

  const refreshFromServer = useCallback(
    async (silent = false) => {
      if (!accountName || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      try {
        if (silent && hydratedRef.current) {
          const verRes = await apiFetch("api/state/version");
          if (!verRes.ok) return;
          const verInfo = (await verRes.json()) as { initialized: boolean; version: number };
          if (verInfo.initialized && verInfo.version === serverVersionRef.current) {
            return;
          }
        }
        const res = await apiFetch("api/state");
        if (!res.ok) return;
        const data = (await res.json()) as {
          initialized: boolean;
          version: number;
          updatedAt?: number;
          db?: OpsDatabase;
        };
        if (!data.initialized) {
          const initial = seedData();
          applyRemoteDb(initial, 0);
          hydratedRef.current = true;
          enqueueServerPush(initial);
        } else if (data.db) {
          applyRemoteDb(data.db, data.version, data.updatedAt);
          hydratedRef.current = true;
          setSyncStatus("synced");
          if (!silent) showToast("已同步云端最新数据");
        }
      } catch {
        if (!silent) showToast("同步失败，请检查网络连接。");
      }
    },
    [accountName, applyRemoteDb, enqueueServerPush, showToast]
  );

  const saveChange = useCallback(
    <T,>(mutator: (draft: OpsDatabase) => T): T => {
      const base = structuredClone(dbRef.current);
      const result = mutator(base);
      try {
        localStorage.setItem(storageKey, JSON.stringify(base));
      } catch {
        // non-fatal when synced to server; warn only in offline standalone mode
        if (!accountName) {
          throw new Error("浏览器存储空间不足或写入受限。请减少照片数量后重试。");
        }
      }
      dbRef.current = base;
      setDb(base);
      if (accountName) {
        enqueueServerPush(base);
      }
      return result;
    },
    [accountName, enqueueServerPush, storageKey]
  );

  const transitionTicket = useCallback(
    (ticketId: string, target: TicketStatus, reason = "") => {
      saveChange((next) => {
        const ticket = next.tickets.find((item) => item.id === ticketId);
        if (!ticket || ticket.offline) {
          throw new Error("该工单已有本机待恢复记录。");
        }
        const allowed: Partial<Record<TicketStatus, TicketStatus[]>> = {
          assigned: ["working"],
          review: ["done"],
          paused: ["new", "assigned", "working"],
        };
        if (!reason && !allowed[ticket.status]?.includes(target)) {
          throw new Error("当前工单状态已变化，请刷新后重试。");
        }
        applyTicketStatus(next, ticket, target, reason);
      });
      showToast("工单状态已更新");
    },
    [saveChange, showToast]
  );

  const generatePlans = useCallback(
    (manual = true) => {
      const current = dbRef.current;
      const candidates = current.plans.filter(
        (plan) =>
          plan.active &&
          plan.date <= d(14) &&
          current.sites.find((s) => s.id === plan.siteId)?.state === "在管" &&
          !current.tickets.some((ticket) => ticket.planId === plan.id && ticket.occurrence === plan.date)
      );
      if (!candidates.length) {
        if (manual) showToast("本轮暂无新工单。同一计划与应做日期只生成一次。");
        return;
      }
      saveChange((next) => {
        for (const plan of candidates) {
          const template = next.templates.find((item) => item.id === plan.template);
          const ticket: Ticket = {
            id: nextId(next.tickets, "WO-", 1048),
            siteId: plan.siteId,
            title: plan.name,
            type: template?.type || "定期巡检",
            priority: "普通",
            status: plan.owner ? "assigned" : "new",
            owner: plan.owner,
            due: plan.date,
            source: "巡检计划",
            checks: template?.items || [...defaultChecks],
            description: `由${plan.mode}计划生成，请按清单记录现场结果。`,
            created: today,
            review: false,
            log: [],
            notes: "",
            completed: "",
            planId: plan.id,
            occurrence: plan.date,
          };
          appendLog(ticket, `建立工单 · ${ticket.source}`);
          next.tickets.unshift(ticket);
        }
      });
      if (manual) showToast(t("已生成 {0} 张巡检工单", candidates.length));
    },
    [saveChange, showToast, t]
  );

  const draftKey = useCallback(
    (id: string) => (accountName ? `rixun-draft-${accountName}:${id}` : `rixun-draft-${id}`),
    [accountName]
  );

  const getDraft = useCallback(
    (id: string): WorkDraft | null => {
      if (draftMemoryRef.current[id]) return draftMemoryRef.current[id];
      try {
        const raw = localStorage.getItem(draftKey(id));
        return raw ? (JSON.parse(raw) as WorkDraft) : null;
      } catch {
        return null;
      }
    },
    [draftKey]
  );

  const writeDraft = useCallback(
    (id: string, draft: WorkDraft) => {
      localStorage.setItem(draftKey(id), JSON.stringify(draft));
      draftMemoryRef.current[id] = draft;
    },
    [draftKey]
  );

  const clearDraft = useCallback(
    (id: string) => {
      delete draftMemoryRef.current[id];
      try {
        localStorage.removeItem(draftKey(id));
      } catch {
        // ignore
      }
    },
    [draftKey]
  );

  const toggleBulkTicket = useCallback((ticketId: string, checked: boolean) => {
    setBulkSelection((prev) => {
      const next = new Set(prev);
      if (checked) next.add(ticketId);
      else next.delete(ticketId);
      return next;
    });
  }, []);

  const clearBulkSelection = useCallback(() => {
    setBulkSelection(new Set());
  }, []);

  const logout = useCallback(
    (isPhone: boolean) => {
      if (!accountName) return;
      const form = document.createElement("form");
      form.method = "post";
      form.action = "logout";
      const fields: Record<string, string> = {
        csrf: getCsrfToken() || "",
        lang,
        view: isPhone ? "mobile" : "desktop",
      };
      for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    },
    [accountName, lang]
  );

  // Sync cross-tab localStorage changes
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        setDb(migrateLifecycle(JSON.parse(event.newValue) as OpsDatabase));
      } catch {
        // ignore
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey]);

  // Resume offline records when online
  const resumeOffline = useCallback(() => {
    if (!navigator.onLine) return;
    const queued = dbRef.current.tickets.filter((ticket) => ticket.offline && ticket.status === "working");
    if (!queued.length) return;
    try {
      saveChange((next) => {
        for (const ticket of next.tickets.filter((item) => item.offline && item.status === "working")) {
          if (ticket.offline?.alert) ticket.followupNeeded = true;
          delete ticket.offline;
          applyTicketStatus(
            next,
            ticket,
            ticket.review ? "review" : "done",
            "网络恢复，已恢复演示提交"
          );
        }
      });
      showToast(t("已恢复 {0} 张工单的离线记录。", queued.length));
    } catch (err) {
      showToast((err as Error).message);
    }
  }, [saveChange, showToast, t]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      resumeOffline();
      void refreshFromServer(true);
    };
    const onOffline = () => {
      setOnline(false);
      setSyncStatus("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [refreshFromServer, resumeOffline]);

  // Initial server hydration + plan initialization + periodic background sync across devices
  const initOnceRef = useRef(false);
  useEffect(() => {
    if (!accountName) {
      if (!initOnceRef.current) {
        initOnceRef.current = true;
        try {
          generatePlans(false);
        } catch {
          // ignore
        }
        if (dbRef.current.tickets.some((ticket) => ticket.offline) && navigator.onLine) {
          resumeOffline();
        }
      }
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const meRes = await apiFetch("api/me");
        if (meRes.ok && !cancelled) {
          setCurrentUser((await meRes.json()) as PlatformUser);
        }
      } catch {
        // ignore
      }
      if (!cancelled) {
        await refreshFromServer(true);
      }
      if (!cancelled && hydratedRef.current && !initOnceRef.current) {
        initOnceRef.current = true;
        try {
          generatePlans(false);
        } catch {
          // ignore
        }
        if (dbRef.current.tickets.some((ticket) => ticket.offline) && navigator.onLine) {
          resumeOffline();
        }
      }
    })();

    const onFocus = () => {
      if (modalTypeRef.current === "none") void refreshFromServer(true);
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && modalTypeRef.current === "none") {
        void refreshFromServer(true);
      }
    }, 12000);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [accountName, generatePlans, refreshFromServer, resumeOffline]);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setModal((prev) => (prev.type === "global-search" ? { type: "none" } : { type: "global-search" }));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const siteMap = useMemo(() => new Map(db.sites.map((s) => [s.id, s])), [db.sites]);
  const reminders = useMemo(() => computeReminders(db), [db]);
  const stockBalance = useMemo(() => computeStockBalance(db), [db]);
  const stockAlerts = useMemo(() => computeStockAlerts(db), [db]);

  const value = useMemo<OpsContextValue>(
    () => ({
      db,
      accountName,
      currentUser,
      syncStatus,
      lastSyncedAt,
      refreshFromServer,
      tech,
      setTech,
      online,
      modal,
      setModal,
      closeModal,
      toastMessage,
      showToast,
      saveChange,
      getSite: (id) => (id ? siteMap.get(id) : undefined),
      getTicket: (id) => (id ? db.tickets.find((item) => item.id === id) : undefined),
      getPlan: (id) => (id ? db.plans.find((item) => item.id === id) : undefined),
      getBuild: (siteId) => (siteId ? db.construction.find((item) => item.siteId === siteId) : undefined),
      getDraft,
      writeDraft,
      clearDraft,
      transitionTicket,
      generatePlans,
      reminders,
      stockAlerts,
      stockBalance,
      bulkSelection,
      toggleBulkTicket,
      clearBulkSelection,
      logout,
    }),
    [
      db,
      accountName,
      currentUser,
      syncStatus,
      lastSyncedAt,
      refreshFromServer,
      tech,
      setTech,
      online,
      modal,
      closeModal,
      toastMessage,
      showToast,
      saveChange,
      siteMap,
      getDraft,
      writeDraft,
      clearDraft,
      transitionTicket,
      generatePlans,
      reminders,
      stockAlerts,
      stockBalance,
      bulkSelection,
      toggleBulkTicket,
      clearBulkSelection,
      logout,
    ]
  );

  return <OpsContext.Provider value={value}>{children}</OpsContext.Provider>;
};

export function useOps(): OpsContextValue {
  const ctx = useContext(OpsContext);
  if (!ctx) throw new Error("useOps must be used within OpsProvider");
  return ctx;
}
