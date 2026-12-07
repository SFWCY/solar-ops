import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTeams,
  d,
  emptyDatabase,
  migrateLifecycle,
  seedData,
} from "@/data/seed";
import { useI18n } from "@/i18n";
import { roleLabels } from "@/lib/access";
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

export interface StaffMember {
  username: string;
  displayName: string;
  role: PlatformUser["role"];
  team: string;
}

export interface StaffDirectoryEntry {
  id: string;
  name: string;
  roleLabel: string;
  team: string;
  username?: string;
  role?: PlatformUser["role"];
  legacy?: boolean;
}

export interface OfflineWorkEntry {
  entryId?: string;
  ticketId: string;
  ticketUid?: string;
  siteId?: string;
  ticketTitle?: string;
  requestId: string;
  notes: string;
  photos: string[];
  uploadedPhotoUrls?: Record<number, string>;
  results: string[];
  alertFollowup: boolean;
  savedAt: number;
  status?: "pending" | "conflict";
  conflictReason?: string;
}

export interface LegacyPendingRecord {
  storageKey: string;
  label: string;
}

export type SyncStatus = "synced" | "syncing" | "offline" | "error";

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

export function getAccountRole(): PlatformUser["role"] {
  const raw = document.querySelector('meta[name="solar-role"]')?.getAttribute("content");
  if (raw === "admin" || raw === "dispatcher" || raw === "field" || raw === "surveyor") return raw;
  return getAccountName() ? "dispatcher" : "admin";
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

function clearLegacyWorkspaceCache() {
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith("rixun-demo-v1:")) localStorage.removeItem(key);
    }
  } catch {
    // The authenticated workspace is always hydrated from the server.
  }
}

function getLegacyOfflineBlobKey(accountName?: string): string {
  return accountName ? `rixun-offline-work:${accountName}` : "";
}

function getOfflineItemPrefix(accountName?: string): string {
  return accountName ? `rixun-offline-item:${accountName}:` : "";
}

function getOfflineItemKey(accountName: string | undefined, entryId: string): string {
  const prefix = getOfflineItemPrefix(accountName);
  return prefix && entryId ? `${prefix}${entryId}` : "";
}

function writeOfflineItem(accountName: string | undefined, entryId: string, entry: OfflineWorkEntry) {
  const itemKey = getOfflineItemKey(accountName, entryId);
  if (!itemKey) return;
  try {
    localStorage.setItem(itemKey, JSON.stringify({ ...entry, entryId }));
  } catch {
    throw new Error("浏览器本地存储空间不足，无法保存离线记录，请清理空间后重试。");
  }
}

function readOfflineItem(accountName: string | undefined, entryId: string): OfflineWorkEntry | null {
  const itemKey = getOfflineItemKey(accountName, entryId);
  if (!itemKey) return null;
  try {
    const raw = localStorage.getItem(itemKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { ...(parsed as OfflineWorkEntry), entryId };
    }
  } catch {
    // ignore malformed item
  }
  return null;
}

function removeOfflineItem(accountName: string | undefined, entryId: string) {
  const itemKey = getOfflineItemKey(accountName, entryId);
  if (!itemKey) return;
  try {
    localStorage.removeItem(itemKey);
  } catch {
    // ignore
  }
}

function migrateLegacyOfflineBlob(accountName?: string) {
  const legacyKey = getLegacyOfflineBlobKey(accountName);
  if (!legacyKey || typeof localStorage === "undefined") return;
  try {
    let raw = localStorage.getItem(legacyKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const remaining = parsed as Record<string, OfflineWorkEntry>;
    for (const [key, entry] of Object.entries(remaining)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const entryId = entry.entryId || entry.requestId || key;
      if (!readOfflineItem(accountName, entryId)) {
        writeOfflineItem(accountName, entryId, {
          ...entry,
          entryId,
          requestId: entry.requestId || entryId,
        });
      }
      // An open page from the previous release may still update the legacy queue.
      if (localStorage.getItem(legacyKey) !== raw) return;
      delete remaining[key];
      if (Object.keys(remaining).length === 0) {
        localStorage.removeItem(legacyKey);
        return;
      }
      raw = JSON.stringify(remaining);
      localStorage.setItem(legacyKey, raw);
    }
  } catch {
    // Leave any records that could not be copied available for export.
  }
}

function readOfflineWorkMap(accountName?: string): Record<string, OfflineWorkEntry> {
  const prefix = getOfflineItemPrefix(accountName);
  if (!prefix || typeof localStorage === "undefined") return {};
  const entries: Record<string, OfflineWorkEntry> = {};
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const storageK = localStorage.key(i);
      if (!storageK || !storageK.startsWith(prefix)) continue;
      const entryId = storageK.slice(prefix.length);
      if (!entryId) continue;
      const item = readOfflineItem(accountName, entryId);
      if (item) {
        entries[entryId] = item;
      }
    }
  } catch {
    // ignore storage errors
  }
  return entries;
}

async function withCrossTabEntryLock(
  lockName: string,
  activeSet: Set<string>,
  fn: () => Promise<void>
): Promise<void> {
  if (
    typeof navigator !== "undefined" &&
    "locks" in navigator &&
    navigator.locks &&
    typeof navigator.locks.request === "function"
  ) {
    await navigator.locks.request(lockName, fn);
    return;
  }
  if (activeSet.has(lockName)) return;
  activeSet.add(lockName);
  try {
    await fn();
  } finally {
    activeSet.delete(lockName);
  }
}

function scanLegacyOfflineRecords(accountName?: string): LegacyPendingRecord[] {
  if (!accountName || typeof localStorage === "undefined") return [];
  const legacyQueueKey = getLegacyOfflineBlobKey(accountName);
  const prefixFamilies: { exact: string; scoped: string; label: string }[] = [
    {
      exact: `rixun-pending-sync:${accountName}`,
      scoped: `rixun-pending-sync:${accountName}:`,
      label: "v17 待同步工作区队列",
    },
    {
      exact: `rixun-conflict-backup:${accountName}`,
      scoped: `rixun-conflict-backup:${accountName}:`,
      label: "v17 冲突备份快照",
    },
    {
      exact: `rixun-pending-sync-v1:${accountName}`,
      scoped: `rixun-pending-sync-v1:${accountName}:`,
      label: "v17 待同步工作区队列",
    },
    {
      exact: `rixun-conflict-backups-v1:${accountName}`,
      scoped: `rixun-conflict-backups-v1:${accountName}:`,
      label: "v17 冲突备份快照",
    },
  ];
  const draftPrefix = `rixun-draft-${accountName}:`;
  const uidDraftPrefix = `rixun-draft-${accountName}:uid:`;
  const results: LegacyPendingRecord[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      const family = prefixFamilies.find((f) => k === f.exact || k.startsWith(f.scoped));
      const isLegacyDraft = k.startsWith(draftPrefix) && !k.startsWith(uidDraftPrefix);
      const isUnmigratedQueue = k === legacyQueueKey;
      if (!family && !isLegacyDraft && !isUnmigratedQueue) continue;
      const raw = localStorage.getItem(k);
      if (!raw || raw === "[]" || raw === "{}") continue;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 0) continue;
      } catch {
        // keep raw text exportable
      }
      results.push({
        storageKey: k,
        label: family?.label || (isUnmigratedQueue ? "待迁移的离线工单记录" : "旧版未绑定工单草稿"),
      });
    }
  } catch {
    // ignore storage access errors
  }
  return results;
}

function downloadJsonFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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

export async function uploadCompressedPhoto(
  file: File,
  scope: "field" | "id_doc" = "field"
): Promise<string> {
  const { blob, dataUrl } = await compressJpegBlob(file);
  if (!getAccountName() || (typeof navigator !== "undefined" && !navigator.onLine)) {
    if (scope === "id_doc") {
      throw new Error("证件附件仅限联网状态下上传至服务端安全存储。");
    }
    return dataUrl;
  }
  const res = await apiFetch(`api/photos?scope=${encodeURIComponent(scope)}`, {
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

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",", 2);
  const mimeMatch = header?.match(/^data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function uploadDataUrlPhoto(dataUrl: string, scope: "field" | "id_doc"): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  const res = await apiFetch(`api/photos?scope=${encodeURIComponent(scope)}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg" },
    body: blob,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || "离线照片上传失败，请稍后重试。");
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

export function computeReminders(db: OpsDatabase, todayStr: string): ReminderItem[] {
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
        plan.date < todayStr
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
        description: `${device.warranty < todayStr ? "质保已到期" : "质保即将到期"} · ${device.warranty}`,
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
  isAdmin: boolean;
  canEditSurvey: boolean;
  canRecordFieldWork: boolean;
  staffDirectory: StaffDirectoryEntry[];
  assignablePeople: string[];
  availableTeams: string[];
  canonicalPersonId: (personRef?: string) => string;
  resolvePersonName: (personRef?: string) => string;
  matchesPerson: (personRef?: string, targetRef?: string) => boolean;
  reloadStaff: () => Promise<void>;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  offlinePendingCount: number;
  offlineConflictCount: number;
  offlineWorkEntries: OfflineWorkEntry[];
  discardOfflineWork: (ticketId: string) => void;
  exportOfflineWork: (ticketId: string) => void;
  legacyOfflineRecords: LegacyPendingRecord[];
  exportLegacyOfflineRecord: (storageKey: string) => void;
  dismissLegacyOfflineRecord: (storageKey: string) => void;
  refreshFromServer: (silent?: boolean) => Promise<void>;
  resetWorkspace: (mode?: "blank" | "uninitialized") => Promise<void>;
  apiMutate: <T = Record<string, unknown>>(
    path: string,
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    body?: unknown
  ) => Promise<T>;
  queueOfflineWork: (entry: Omit<OfflineWorkEntry, "savedAt">) => void;
  tech: string;
  setTech: (next: string) => void;
  online: boolean;
  modal: ModalState;
  setModal: (next: ModalState) => void;
  closeModal: () => void;
  toastMessage: ToastMessage | null;
  showToast: (text: string) => void;
  getSite: (id: string | undefined) => Site | undefined;
  getTicket: (id: string | undefined) => Ticket | undefined;
  getPlan: (id: string | undefined) => Plan | undefined;
  getBuild: (siteId: string | undefined) => OpsDatabase["construction"][number] | undefined;
  getDraft: (ticketId: string, ticketUid?: string) => WorkDraft | null;
  writeDraft: (ticketId: string, draft: WorkDraft, ticketUid?: string) => void;
  clearDraft: (ticketId: string, ticketUid?: string) => void;
  transitionTicket: (ticketId: string, target: TicketStatus, reason?: string) => Promise<boolean>;
  generatePlans: (manual?: boolean) => Promise<void>;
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
  const initialRole = getAccountRole();
  const itemPrefix = useMemo(() => getOfflineItemPrefix(accountName), [accountName]);
  const legacyOfflineKey = useMemo(() => getLegacyOfflineBlobKey(accountName), [accountName]);

  const [rawDb, setRawDb] = useState<OpsDatabase>(() => accountName ? emptyDatabase() : seedData());
  const [offlineWorkMap, setOfflineWorkMap] = useState<Record<string, OfflineWorkEntry>>(() =>
    readOfflineWorkMap(accountName)
  );
  const [legacyOfflineRecords, setLegacyOfflineRecords] = useState<LegacyPendingRecord[]>(() =>
    scanLegacyOfflineRecords(accountName)
  );
  const [tech, setTechState] = useState<string>(() => {
    try {
      return localStorage.getItem("rixun-tech") || "";
    } catch {
      return "";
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
          role: initialRole,
          team: "",
          active: true,
          createdAt: 0,
        }
      : null
  );
  const role = currentUser?.role || initialRole;
  const isAdmin = role === "admin";
  const canEditSurvey = isAdmin || role === "surveyor";
  const canRecordFieldWork = isAdmin || role === "field";
  useEffect(() => {
    if (accountName) clearLegacyWorkspaceCache();
  }, [accountName]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [ambiguousLegacyNames, setAmbiguousLegacyNames] = useState<string[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : accountName ? "syncing" : "synced"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [modal, setModalState] = useState<ModalState>({ type: "none" });
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(null);
  const [bulkSelection, setBulkSelection] = useState<Set<string>>(() => new Set());

  const serverRevisionRef = useRef<number>(0);
  const hydratedRef = useRef<boolean>(false);
  const bootstrapLockRef = useRef<boolean>(false);
  const resumingOfflineRef = useRef<boolean>(false);
  const activeLocksRef = useRef<Set<string>>(new Set());
  const lastRemoteDbRef = useRef<OpsDatabase | null>(null);
  const draftMemoryRef = useRef<Record<string, WorkDraft>>({});
  const toastTimerRef = useRef<number | undefined>(undefined);
  const modalTypeRef = useRef(modal.type);
  useEffect(() => {
    modalTypeRef.current = modal.type;
  }, [modal.type]);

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

  const setModal = useCallback((next: ModalState) => {
    switch (next.type) {
      case "build-survey":
        if (!canEditSurvey) return;
        break;
      case "build-stage":
      case "work":
        if (!canRecordFieldWork) return;
        break;
      case "reason":
        if (!isAdmin && !(role === "field" && next.target === "paused")) return;
        break;
      case "none":
      case "global-search":
      case "alerts":
      case "demo-info":
      case "account":
      case "change-password":
      case "more-menu":
      case "ticket-drawer":
        break;
      default:
        if (!isAdmin) return;
    }
    setModalState(next);
  }, [canEditSurvey, canRecordFieldWork, isAdmin, role]);

  const closeModal = useCallback(() => setModalState({ type: "none" }), []);

  const setTech = useCallback((next: string) => {
    setTechState(next);
    try {
      localStorage.setItem("rixun-tech", next);
    } catch {
      // ignore
    }
  }, []);

  const db = useMemo<OpsDatabase>(() => {
    const entries = Object.values(offlineWorkMap);
    if (entries.length === 0) return rawDb;
    const pendingByUid = new Map<string, OfflineWorkEntry>();
    for (const entry of entries) {
      if (entry.status !== "conflict" && entry.ticketUid) {
        const previous = pendingByUid.get(entry.ticketUid);
        if (!previous || previous.savedAt < entry.savedAt) {
          pendingByUid.set(entry.ticketUid, entry);
        }
      }
    }
    if (pendingByUid.size === 0) return rawDb;
    return {
      ...rawDb,
      tickets: rawDb.tickets.map((tk) => {
        const queued = tk.uid ? pendingByUid.get(tk.uid) : undefined;
        if (!queued) {
          return tk;
        }
        return {
          ...tk,
          notes: queued.notes,
          photos: queued.photos,
          results: queued.results,
          offline: { alert: queued.alertFollowup },
        };
      }),
    };
  }, [rawDb, offlineWorkMap]);

  const applyRemoteDb = useCallback(
    (remoteDb: OpsDatabase, revision: number) => {
      const normalized = migrateLifecycle(remoteDb);
      serverRevisionRef.current = revision;
      hydratedRef.current = true;
      lastRemoteDbRef.current = normalized;
      setRawDb(normalized);
      setLastSyncedAt(Date.now());
    },
    []
  );

  const reloadStaff = useCallback(async () => {
    if (!accountName || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    try {
      const res = await apiFetch("api/staff");
      if (res.ok) {
        const data = (await res.json()) as {
          staff?: StaffMember[];
          ambiguousLegacyNames?: string[];
        };
        if (Array.isArray(data.staff)) {
          setStaffList(data.staff);
          const mine = data.staff.find((s) => s.username === accountName);
          if (mine) {
            setCurrentUser((prev) =>
              prev
                ? { ...prev, displayName: mine.displayName, role: mine.role, team: mine.team }
                : prev
            );
          }
        }
        if (Array.isArray(data.ambiguousLegacyNames)) {
          setAmbiguousLegacyNames(data.ambiguousLegacyNames);
        }
      }
    } catch {
      // ignore network error
    }
  }, [accountName]);

  const refreshFromServer = useCallback(
    async (silent = false) => {
      if (!accountName || (typeof navigator !== "undefined" && !navigator.onLine)) return;
      const reqRev = serverRevisionRef.current;
      try {
        if (silent && hydratedRef.current) {
          const verRes = await apiFetch("api/state/version");
          if (verRes.status === 401) window.location.reload();
          if (!verRes.ok) return;
          const verInfo = (await verRes.json()) as { initialized: boolean; revision: number };
          if (verInfo.initialized && verInfo.revision === serverRevisionRef.current) {
            return;
          }
        }
        const res = await apiFetch("api/state");
        if (res.status === 401) window.location.reload();
        if (!res.ok) return;
        const data = (await res.json()) as {
          initialized: boolean;
          revision: number;
          db?: OpsDatabase | null;
        };
        if (hydratedRef.current && data.revision < Math.max(reqRev, serverRevisionRef.current)) {
          return;
        }
        if (!data.initialized) {
          if (isAdmin && data.revision === 0 && !bootstrapLockRef.current) {
            bootstrapLockRef.current = true;
            try {
              const bootRes = await apiFetch("api/state/bootstrap", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ db: seedData() }),
              });
              if (bootRes.ok) {
                const againRes = await apiFetch("api/state");
                if (againRes.ok) {
                  const againData = (await againRes.json()) as {
                    initialized: boolean;
                    revision: number;
                    db?: OpsDatabase | null;
                  };
                  if (againData.db) {
                    applyRemoteDb(againData.db, againData.revision);
                    setSyncStatus("synced");
                    return;
                  }
                }
              }
            } finally {
              bootstrapLockRef.current = false;
            }
          }
          applyRemoteDb(emptyDatabase(), data.revision);
          setSyncStatus("synced");
          if (!silent) showToast("当前工作区尚未录入业务数据。");
          return;
        }
        if (data.db) {
          applyRemoteDb(data.db, data.revision);
          setSyncStatus("synced");
          if (!silent) showToast("已同步服务端最新数据");
        }
      } catch {
        setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
        if (!silent) showToast("同步失败，请检查网络连接。");
      }
    },
    [accountName, applyRemoteDb, isAdmin, showToast]
  );

  const apiMutate = useCallback(
    async <T = Record<string, unknown>>(
      path: string,
      method: "POST" | "PATCH" | "PUT" | "DELETE",
      body?: unknown
    ): Promise<T> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("当前处于离线状态，请联网后再执行此操作。");
      }
      setSyncStatus("syncing");
      try {
        const res = await apiFetch(path, {
          method,
          headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const payload = (await res.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
        } & T;
        if (!res.ok) {
          setSyncStatus("error");
          throw new Error(payload.message || payload.error || "操作失败，请稍后重试。");
        }
        await refreshFromServer(true);
        setSyncStatus("synced");
        return payload;
      } catch (err) {
        setSyncStatus(typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error");
        throw err;
      }
    },
    [refreshFromServer]
  );

  const queueOfflineWork = useCallback(
    (entry: Omit<OfflineWorkEntry, "savedAt">) => {
      if (!accountName) return;
      const reqId =
        entry.requestId ||
        (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
      const entryKey = entry.entryId || reqId;
      const record: OfflineWorkEntry = {
        ...entry,
        entryId: entryKey,
        requestId: reqId,
        status: entry.status || "pending",
        savedAt: Date.now(),
      };
      // Keep concurrently saved reports until each one is acknowledged or can be reviewed.
      writeOfflineItem(accountName, entryKey, record);
      setOfflineWorkMap(readOfflineWorkMap(accountName));
    },
    [accountName]
  );

  const discardOfflineWork = useCallback(
    (entryKey: string) => {
      if (!accountName) return;
      removeOfflineItem(accountName, entryKey);
      setOfflineWorkMap(readOfflineWorkMap(accountName));
    },
    [accountName]
  );

  const exportOfflineWork = useCallback(
    (entryKey: string) => {
      const entry = readOfflineItem(accountName, entryKey);
      if (!entry) return;
      downloadJsonFile(`offline-work-${entry.ticketId}.json`, JSON.stringify(entry, null, 2));
    },
    [accountName]
  );

  const exportLegacyOfflineRecord = useCallback(
    (k: string) => {
      if (!legacyOfflineRecords.some((record) => record.storageKey === k)) return;
      const raw = localStorage.getItem(k);
      if (!raw) return;
      downloadJsonFile(`legacy-offline-${Date.now()}.json`, raw);
    },
    [legacyOfflineRecords]
  );

  const dismissLegacyOfflineRecord = useCallback((k: string) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
    setLegacyOfflineRecords((prev) => prev.filter((r) => r.storageKey !== k));
  }, []);

  const migrateOfflineWork = useCallback(async () => {
    if (!accountName) return;
    await withCrossTabEntryLock(`rixun-offline-migrate:${accountName}`, activeLocksRef.current, async () => {
      migrateLegacyOfflineBlob(accountName);
    });
    setOfflineWorkMap(readOfflineWorkMap(accountName));
    setLegacyOfflineRecords(scanLegacyOfflineRecords(accountName));
  }, [accountName]);

  const resumeOfflineWork = useCallback(async () => {
    if (!canRecordFieldWork || !accountName || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    if (resumingOfflineRef.current) return;
    resumingOfflineRef.current = true;
    try {
      const initialMap = readOfflineWorkMap(accountName);
      const entryKeys = Object.keys(initialMap)
        .filter((key) => initialMap[key].status !== "conflict")
        .sort((left, right) => initialMap[right].savedAt - initialMap[left].savedAt);
      if (entryKeys.length === 0) return;
      let syncedCount = 0;
      let conflictCount = 0;
      for (const entryKey of entryKeys) {
        const lockName = `rixun-offline-resume:${accountName}:${entryKey}`;
        await withCrossTabEntryLock(lockName, activeLocksRef.current, async () => {
          if (!navigator.onLine) return;
          const item = readOfflineItem(accountName, entryKey);
          if (!item || item.status === "conflict") return;
          if (!item.ticketUid) {
            writeOfflineItem(accountName, entryKey, {
              ...item,
              status: "conflict",
              conflictReason: "旧版离线记录缺少工单唯一标识，无法自动确认归属，请人工核对后处理。",
            });
            setOfflineWorkMap(readOfflineWorkMap(accountName));
            conflictCount += 1;
            return;
          }

          const attemptSubmit = async (retriedMissingPhoto: boolean): Promise<void> => {
            let current = readOfflineItem(accountName, entryKey);
            if (!current || current.status === "conflict") return;
            const uploadedMap: Record<number, string> = { ...(current.uploadedPhotoUrls || {}) };

            // Upload local data:image/ photos to server and record URLs side-by-side without overwriting
            // original local photo bytes, so if orphan cleanup removes pre-uploads we can still recover.
            for (let idx = 0; idx < current.photos.length; idx += 1) {
              const rawPhoto = current.photos[idx];
              if (rawPhoto && rawPhoto.trim().toLowerCase().startsWith("data:image/") && !uploadedMap[idx]) {
                const uploadedUrl = await uploadDataUrlPhoto(rawPhoto, "field");
                uploadedMap[idx] = uploadedUrl;
                const latestBeforePhoto = readOfflineItem(accountName, entryKey);
                if (
                  !latestBeforePhoto ||
                  latestBeforePhoto.requestId !== current.requestId ||
                  latestBeforePhoto.savedAt !== current.savedAt
                ) {
                  return;
                }
                current = {
                  ...latestBeforePhoto,
                  uploadedPhotoUrls: { ...uploadedMap },
                };
                writeOfflineItem(accountName, entryKey, current);
                setOfflineWorkMap(readOfflineWorkMap(accountName));
              }
            }

            const submitPhotos = current.photos.map((p, idx) => uploadedMap[idx] || p);
            const res = await apiFetch(`api/tickets/${encodeURIComponent(current.ticketId)}/work`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ticketUid: current.ticketUid,
                requestId: current.requestId,
                notes: current.notes,
                photos: submitPhotos,
                results: current.results,
                alertFollowup: current.alertFollowup,
              }),
            });

            if (res.ok) {
              const latest = readOfflineItem(accountName, entryKey);
              if (latest && latest.requestId === current.requestId && latest.savedAt === current.savedAt) {
                removeOfflineItem(accountName, entryKey);
                setOfflineWorkMap(readOfflineWorkMap(accountName));
                syncedCount += 1;
              }
              return;
            }

            if (res.status >= 400 && res.status < 500 && res.status !== 401) {
              const errPayload = (await res.json().catch(() => ({}))) as {
                message?: string;
                error?: string;
              };
              const latest = readOfflineItem(accountName, entryKey);
              if (!latest || latest.requestId !== current.requestId || latest.savedAt !== current.savedAt) {
                return;
              }
              if (
                res.status === 422 &&
                errPayload.error === "missing_photo_ref" &&
                !retriedMissingPhoto &&
                Object.keys(uploadedMap).length > 0 &&
                latest.photos.some((p) => p.trim().toLowerCase().startsWith("data:image/"))
              ) {
                const newReqId =
                  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
                writeOfflineItem(accountName, entryKey, {
                  ...latest,
                  requestId: newReqId,
                  uploadedPhotoUrls: {},
                });
                setOfflineWorkMap(readOfflineWorkMap(accountName));
                await attemptSubmit(true);
                return;
              }
              writeOfflineItem(accountName, entryKey, {
                ...latest,
                status: "conflict",
                conflictReason:
                  errPayload.message || errPayload.error || "工单状态已变化，无法自动提交。",
              });
              setOfflineWorkMap(readOfflineWorkMap(accountName));
              conflictCount += 1;
            }
          };

          try {
            await attemptSubmit(false);
          } catch {
            // Keep queued entry with original local photo bytes intact for next attempt
          }
        });
      }
      if (syncedCount > 0) {
        await refreshFromServer(true);
        showToast(t("已恢复 {0} 张工单的离线记录。", syncedCount));
      } else if (conflictCount > 0) {
        showToast(t("有 {0} 条离线现场记录存在冲突，已保留在「数据管理」中供核对。", conflictCount));
      }
    } finally {
      resumingOfflineRef.current = false;
    }
  }, [accountName, canRecordFieldWork, refreshFromServer, showToast, t]);

  const resetWorkspace = useCallback(
    async (mode: "blank" | "uninitialized" = "blank") => {
      if (!accountName) return;
      const res = await apiFetch("api/state/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || "重置工作区失败。");
      }
      const existing = readOfflineWorkMap(accountName);
      for (const [k, v] of Object.entries(existing)) {
        if (v.status !== "conflict") {
          removeOfflineItem(accountName, k);
        }
      }
      setOfflineWorkMap(readOfflineWorkMap(accountName));
      serverRevisionRef.current = 0;
      await refreshFromServer(true);
      showToast(mode === "blank" ? "已重置为空白生产工作区。" : "工作区已清空为未初始化状态。");
    },
    [accountName, refreshFromServer, showToast]
  );

  const transitionTicket = useCallback(
    async (ticketId: string, target: TicketStatus, reason = ""): Promise<boolean> => {
      if (!canRecordFieldWork) return false;
      try {
        await apiMutate(`api/tickets/${encodeURIComponent(ticketId)}/transition`, "POST", {
          target,
          reason,
        });
        showToast("工单状态已更新");
        return true;
      } catch (err) {
        showToast((err as Error).message);
        return false;
      }
    },
    [apiMutate, canRecordFieldWork, showToast]
  );

  const generatePlans = useCallback(
    async (manual = true) => {
      if (!accountName || (typeof navigator !== "undefined" && !navigator.onLine)) {
        if (manual) showToast("当前处于离线状态，无法运行调度。");
        return;
      }
      try {
        const res = await apiMutate<{ created: number }>("api/plans/generate", "POST", {});
        if (res.created > 0) {
          showToast(t("已生成 {0} 张巡检工单", res.created));
        } else if (manual) {
          showToast("本轮暂无新工单。同一计划与应做日期只生成一次。");
        }
      } catch (err) {
        if (manual) showToast((err as Error).message);
      }
    },
    [accountName, apiMutate, showToast, t]
  );

  const draftKey = useCallback(
    (id: string, ticketUid?: string): string => {
      if (accountName) {
        return ticketUid ? `rixun-draft-${accountName}:uid:${ticketUid}` : "";
      }
      return `rixun-draft-${id}`;
    },
    [accountName]
  );

  const getDraft = useCallback(
    (id: string, ticketUid?: string): WorkDraft | null => {
      const k = draftKey(id, ticketUid);
      if (!k) return null;
      const memKey = ticketUid || id;
      const mem = draftMemoryRef.current[memKey];
      if (mem && (!ticketUid || !mem.ticketUid || mem.ticketUid === ticketUid)) return mem;
      try {
        const raw = localStorage.getItem(k);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as WorkDraft;
        if (ticketUid && parsed.ticketUid && parsed.ticketUid !== ticketUid) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    [draftKey]
  );

  const writeDraft = useCallback(
    (id: string, draft: WorkDraft, ticketUid?: string) => {
      const k = draftKey(id, ticketUid);
      if (!k) {
        throw new Error("当前工单缺少唯一标识，请刷新页面后重试。");
      }
      const nextDraft: WorkDraft = ticketUid ? { ...draft, ticketUid } : { ...draft };
      localStorage.setItem(k, JSON.stringify(nextDraft));
      draftMemoryRef.current[ticketUid || id] = nextDraft;
    },
    [draftKey]
  );

  const clearDraft = useCallback(
    (id: string, ticketUid?: string) => {
      delete draftMemoryRef.current[ticketUid || id];
      const k = draftKey(id, ticketUid);
      if (!k) return;
      try {
        localStorage.removeItem(k);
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

  const runAutoDuePlanSweep = useCallback(async () => {
    const cur = lastRemoteDbRef.current;
    if (!isAdmin || !cur || !accountName || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    const horizon = d(14);
    const activeSites = new Set(cur.sites.filter((s) => s.state === "在管").map((s) => s.id));
    const existingKeys = new Set(
      cur.tickets.filter((tk) => tk.planId && tk.occurrence).map((tk) => `${tk.planId}|${tk.occurrence}`)
    );
    const hasDue = cur.plans.some(
      (pl) =>
        pl.active &&
        pl.date <= horizon &&
        activeSites.has(pl.siteId) &&
        !existingKeys.has(`${pl.id}|${pl.date}`)
    );
    if (hasDue) {
      await generatePlans(false);
    }
  }, [accountName, generatePlans, isAdmin]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void (async () => {
        await migrateOfflineWork();
        await resumeOfflineWork();
        await refreshFromServer(true);
        await reloadStaff();
        await runAutoDuePlanSweep();
      })();
    };
    const onOffline = () => {
      setOnline(false);
      setSyncStatus("offline");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const onStorage = (ev: StorageEvent) => {
      if (
        ev.key === null ||
        (legacyOfflineKey && ev.key === legacyOfflineKey) ||
        (itemPrefix && ev.key.startsWith(itemPrefix))
      ) {
        setOfflineWorkMap(readOfflineWorkMap(accountName));
      }
      if (ev.key === null || ev.key === legacyOfflineKey) {
        setLegacyOfflineRecords(scanLegacyOfflineRecords(accountName));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("storage", onStorage);
    };
  }, [accountName, itemPrefix, legacyOfflineKey, migrateOfflineWork, refreshFromServer, reloadStaff, resumeOfflineWork, runAutoDuePlanSweep]);

  useEffect(() => {
    if (!accountName) return;
    let cancelled = false;
    (async () => {
      await migrateOfflineWork();
      if (cancelled) return;
      try {
        const meRes = await apiFetch("api/me");
        if (meRes.ok && !cancelled) {
          const me = (await meRes.json()) as PlatformUser;
          setCurrentUser(me);
          if (me.role === "field") {
            setTechState(me.username);
          } else {
            setTechState((prev) => prev || me.username);
          }
        }
      } catch {
        // ignore
      }
      if (!cancelled) await reloadStaff();
      if (!cancelled) await refreshFromServer(true);
      if (!cancelled) await resumeOfflineWork();
      if (!cancelled) await runAutoDuePlanSweep();
    })();

    const onFocus = () => {
      if (modalTypeRef.current === "none") {
        void refreshFromServer(true);
        void reloadStaff();
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (modalTypeRef.current === "none") {
        void refreshFromServer(true);
      } else {
        void apiFetch("api/me").then((res) => {
          if (res.status === 401) window.location.reload();
        }).catch(() => {});
      }
    }, 12000);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [accountName, migrateOfflineWork, refreshFromServer, reloadStaff, resumeOfflineWork, runAutoDuePlanSweep]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setModalState((prev) => (prev.type === "global-search" ? { type: "none" } : { type: "global-search" }));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const ambiguousNameSet = useMemo(() => new Set(ambiguousLegacyNames), [ambiguousLegacyNames]);

  const staffDirectory = useMemo<StaffDirectoryEntry[]>(() => {
    const byId = new Map<string, StaffDirectoryEntry>();
    const uniqueNameToUsername = new Map<string, string | null>();
    const lowerUsernames = new Set(staffList.map((s) => s.username.toLowerCase()));
    for (const s of staffList) {
      const name = (s.displayName || s.username).trim();
      byId.set(s.username, {
        id: s.username,
        name,
        roleLabel: roleLabels[s.role],
        team: s.team || "",
        username: s.username,
        role: s.role,
      });
      const collidesWithOtherUsername =
        name.toLowerCase() !== s.username.toLowerCase() && lowerUsernames.has(name.toLowerCase());
      if (ambiguousNameSet.has(name) || collidesWithOtherUsername) {
        uniqueNameToUsername.set(name, null);
      } else if (!uniqueNameToUsername.has(name)) {
        uniqueNameToUsername.set(name, s.username);
      } else {
        uniqueNameToUsername.set(name, null);
      }
    }
    const resolveToExisting = (ref: string) =>
      byId.has(ref) || (!ambiguousNameSet.has(ref) && Boolean(uniqueNameToUsername.get(ref)));

    for (const tk of db.tickets) {
      if (tk.owner && !resolveToExisting(tk.owner)) {
        byId.set(tk.owner, {
          id: tk.owner,
          name: tk.owner,
          roleLabel: ambiguousNameSet.has(tk.owner) ? "待核对（同名历史）" : "历史指派人",
          team: "",
          legacy: true,
        });
      }
    }
    for (const s of db.sites) {
      if (s.owner && !resolveToExisting(s.owner)) {
        byId.set(s.owner, {
          id: s.owner,
          name: s.owner,
          roleLabel: ambiguousNameSet.has(s.owner) ? "待核对（同名历史）" : "历史负责人",
          team: "",
          legacy: true,
        });
      }
    }
    for (const pl of db.plans) {
      if (pl.owner && !resolveToExisting(pl.owner)) {
        byId.set(pl.owner, {
          id: pl.owner,
          name: pl.owner,
          roleLabel: ambiguousNameSet.has(pl.owner) ? "待核对（同名历史）" : "历史负责人",
          team: "",
          legacy: true,
        });
      }
    }
    return Array.from(byId.values());
  }, [staffList, db.tickets, db.sites, db.plans, ambiguousNameSet]);

  const { staffByIdMap, uniqueNameMap } = useMemo(() => {
    const byId = new Map<string, StaffDirectoryEntry>();
    const nameCounts = new Map<string, StaffDirectoryEntry[]>();
    for (const entry of staffDirectory) {
      byId.set(entry.id, entry);
      if (entry.username && !ambiguousNameSet.has(entry.name)) {
        const list = nameCounts.get(entry.name) || [];
        list.push(entry);
        nameCounts.set(entry.name, list);
      }
    }
    const uniqueNames = new Map<string, StaffDirectoryEntry>();
    for (const [name, list] of nameCounts.entries()) {
      if (list.length === 1 && !ambiguousNameSet.has(name)) {
        uniqueNames.set(name, list[0]);
      }
    }
    return { staffByIdMap: byId, uniqueNameMap: uniqueNames };
  }, [staffDirectory, ambiguousNameSet]);

  const canonicalPersonId = useCallback(
    (personRef?: string) => {
      if (!personRef) return "";
      return staffByIdMap.get(personRef)?.id || uniqueNameMap.get(personRef)?.id || personRef;
    },
    [staffByIdMap, uniqueNameMap]
  );

  const resolvePersonName = useCallback(
    (personRef?: string) => {
      if (!personRef) return "";
      const byId = staffByIdMap.get(personRef);
      if (byId) return byId.name;
      const byUniqueName = uniqueNameMap.get(personRef);
      if (byUniqueName) return byUniqueName.name;
      return personRef;
    },
    [staffByIdMap, uniqueNameMap]
  );

  const matchesPerson = useCallback(
    (personRef?: string, targetRef?: string) => {
      if (!personRef || !targetRef) return false;
      if (personRef === targetRef) return true;
      return canonicalPersonId(personRef) === canonicalPersonId(targetRef);
    },
    [canonicalPersonId]
  );

  const assignablePeople = useMemo(() => staffDirectory.map((item) => item.id), [staffDirectory]);

  const availableTeams = useMemo(() => {
    const set = new Set<string>(role === "admin" || role === "dispatcher" ? buildTeams : []);
    for (const s of staffList) {
      if (s.team?.trim()) set.add(s.team.trim());
    }
    for (const job of db.construction) {
      if (job.team?.trim()) set.add(job.team.trim());
    }
    for (const mv of db.stockMoves) {
      if (mv.team?.trim()) set.add(mv.team.trim());
    }
    return Array.from(set);
  }, [role, staffList, db.construction, db.stockMoves]);

  useEffect(() => {
    if (staffList.length > 0 && tech && !staffByIdMap.has(tech)) {
      const migrated = uniqueNameMap.get(tech);
      if (migrated) setTechState(migrated.id);
    }
  }, [staffList.length, tech, staffByIdMap, uniqueNameMap]);

  useEffect(() => {
    if (!tech && assignablePeople.length > 0) {
      setTechState(assignablePeople[0]);
    }
  }, [tech, assignablePeople]);

  const siteMap = useMemo(() => new Map(db.sites.map((s) => [s.id, s])), [db.sites]);
  const todayStr = d(0);
  const reminders = useMemo(() => computeReminders(db, todayStr), [db, todayStr]);
  const stockBalance = useMemo(() => computeStockBalance(db), [db]);
  const stockAlerts = useMemo(() => computeStockAlerts(db), [db]);
  const offlineWorkEntries = useMemo(() => canRecordFieldWork ? Object.values(offlineWorkMap) : [], [offlineWorkMap, canRecordFieldWork]);
  const offlinePendingCount = useMemo(
    () => offlineWorkEntries.filter((e) => e.status !== "conflict").length,
    [offlineWorkEntries]
  );
  const offlineConflictCount = useMemo(
    () => offlineWorkEntries.filter((e) => e.status === "conflict").length,
    [offlineWorkEntries]
  );

  const value = useMemo<OpsContextValue>(
    () => ({
      db,
      accountName,
      currentUser,
      isAdmin,
      canEditSurvey,
      canRecordFieldWork,
      staffDirectory,
      assignablePeople,
      availableTeams,
      canonicalPersonId,
      resolvePersonName,
      matchesPerson,
      reloadStaff,
      syncStatus,
      lastSyncedAt,
      offlinePendingCount,
      offlineConflictCount,
      offlineWorkEntries,
      discardOfflineWork,
      exportOfflineWork,
      legacyOfflineRecords: isAdmin ? legacyOfflineRecords : [],
      exportLegacyOfflineRecord,
      dismissLegacyOfflineRecord,
      refreshFromServer,
      resetWorkspace,
      apiMutate,
      queueOfflineWork,
      tech: tech || assignablePeople[0] || currentUser?.username || "",
      setTech,
      online,
      modal,
      setModal,
      closeModal,
      toastMessage,
      showToast,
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
      isAdmin,
      canEditSurvey,
      canRecordFieldWork,
      staffDirectory,
      assignablePeople,
      availableTeams,
      canonicalPersonId,
      resolvePersonName,
      matchesPerson,
      reloadStaff,
      syncStatus,
      lastSyncedAt,
      offlinePendingCount,
      offlineConflictCount,
      offlineWorkEntries,
      discardOfflineWork,
      exportOfflineWork,
      legacyOfflineRecords,
      exportLegacyOfflineRecord,
      dismissLegacyOfflineRecord,
      refreshFromServer,
      resetWorkspace,
      apiMutate,
      queueOfflineWork,
      tech,
      setTech,
      online,
      modal,
      setModal,
      closeModal,
      toastMessage,
      showToast,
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

export function useStaffOptions(workAssignees = false): { value: string; label: string }[] {
  const { staffDirectory } = useOps();
  const { t } = useI18n();
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of staffDirectory) {
      counts.set(entry.name, (counts.get(entry.name) || 0) + 1);
    }
    return staffDirectory.filter((entry) => !workAssignees || !entry.role || ["field", "admin"].includes(entry.role)).map((entry) => ({
      value: entry.id,
      label:
        entry.username && (counts.get(entry.name) || 0) > 1
          ? `${t(entry.name)} (@${entry.username})`
          : t(entry.name),
    }));
  }, [staffDirectory, t, workAssignees]);
}
