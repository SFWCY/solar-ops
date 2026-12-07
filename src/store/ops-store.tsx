import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  buildTeams,
  d,
  dayShift,
  defaultChecks,
  emptyDatabase,
  migrateLifecycle,
  now,
  seedData,
  statusLabels,
  today,
} from "@/data/seed";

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
  legacy?: boolean;
}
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

export type SyncStatus = "synced" | "syncing" | "offline" | "conflict" | "error";

export interface ConflictBackupEntry {
  id: string;
  savedAt: number;
  reason: string;
  conflictedDb: OpsDatabase;
}

let claimedTabId: string | null = null;

function getTabId(accountName?: string): string {
  if (claimedTabId) return claimedTabId;
  const key = "rixun-tab-id";
  const hbPrefix = `rixun-tab-alive:${accountName || "_anon"}:`;
  const makeFresh = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  let chosen = "";
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) {
      let ownedByLiveTab = false;
      try {
        const hbRaw = localStorage.getItem(`${hbPrefix}${existing}`);
        const hbTs = hbRaw ? Number(hbRaw) : 0;
        if (hbTs && Date.now() - hbTs <= 7000) {
          ownedByLiveTab = true;
        }
      } catch {
        // ignore localStorage read failure
      }
      if (!ownedByLiveTab) {
        chosen = existing;
      }
    }
    if (!chosen) {
      chosen = makeFresh();
      window.sessionStorage.setItem(key, chosen);
    }
  } catch {
    chosen = makeFresh();
  }
  try {
    localStorage.setItem(`${hbPrefix}${chosen}`, String(Date.now()));
  } catch {
    // ignore storage quota warning
  }
  claimedTabId = chosen;
  return chosen;
}

function readConflictBackupsFromStorage(backupKey: string): ConflictBackupEntry[] {
  if (!backupKey) return [];
  try {
    const raw = localStorage.getItem(backupKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is ConflictBackupEntry =>
          Boolean(item && typeof item === "object" && "conflictedDb" in item && "id" in item)
      );
    }
    if (parsed && typeof parsed === "object" && "conflictedDb" in parsed) {
      const legacy = parsed as { savedAt?: number; reason?: string; conflictedDb: OpsDatabase };
      return [
        {
          id: `legacy-${legacy.savedAt || Date.now()}`,
          savedAt: legacy.savedAt || Date.now(),
          reason: legacy.reason || "conflict",
          conflictedDb: legacy.conflictedDb,
        },
      ];
    }
  } catch {
    // ignore malformed backup storage
  }
  return [];
}

function writeConflictBackupsToStorage(backupKey: string, entries: ConflictBackupEntry[]) {
  if (!backupKey) return;
  if (entries.length === 0) {
    localStorage.removeItem(backupKey);
    return;
  }
  localStorage.setItem(backupKey, JSON.stringify(entries));
}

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

export async function uploadCompressedPhoto(
  file: File,
  scope: "field" | "id_doc" = "field"
): Promise<string> {
  const { blob, dataUrl } = await compressJpegBlob(file);
  if (!getAccountName() || (typeof navigator !== "undefined" && !navigator.onLine)) {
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

function replaceDataUrlInDb(
  target: OpsDatabase,
  oldUrl: string,
  newUrl: string,
  scope: "field" | "id_doc"
) {
  if (scope === "id_doc") {
    for (const job of target.construction) {
      if (job.survey?.docPhotos) {
        for (const key of ["idCopy", "householdCopy"]) {
          if (job.survey.docPhotos[key] === oldUrl) {
            job.survey.docPhotos[key] = newUrl;
          }
        }
      }
    }
    return;
  }

  for (const tk of target.tickets) {
    if (Array.isArray(tk.photos)) {
      tk.photos = tk.photos.map((p) => (p === oldUrl ? newUrl : p));
    }
  }
  for (const job of target.construction) {
    if (job.survey?.docPhotos) {
      for (const key of Object.keys(job.survey.docPhotos)) {
        if (key !== "idCopy" && key !== "householdCopy" && job.survey.docPhotos[key] === oldUrl) {
          job.survey.docPhotos[key] = newUrl;
        }
      }
    }
    if (Array.isArray(job.entries)) {
      for (const entry of job.entries) {
        if (Array.isArray(entry.photos)) {
          entry.photos = entry.photos.map((p) => (p === oldUrl ? newUrl : p));
        }
        if (entry.evidencePhotos) {
          for (const key of Object.keys(entry.evidencePhotos)) {
            entry.evidencePhotos[key] = entry.evidencePhotos[key].map((p) =>
              p === oldUrl ? newUrl : p
            );
          }
        }
      }
    }
  }
}

async function materializeInlinePhotos(
  snapshot: OpsDatabase,
  onUploaded: (oldUrl: string, newUrl: string, scope: "field" | "id_doc") => void
): Promise<boolean> {
  const pending: { url: string; scope: "field" | "id_doc" }[] = [];
  const seen = new Set<string>();
  const collect = (val: unknown, scope: "field" | "id_doc") => {
    if (typeof val !== "string" || !val.trim().toLowerCase().startsWith("data:image/")) return;
    const dedupKey = `${scope}::${val}`;
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      pending.push({ url: val, scope });
    }
  };

  for (const tk of snapshot.tickets) {
    (tk.photos || []).forEach((p) => collect(p, "field"));
  }
  for (const job of snapshot.construction) {
    if (job.survey?.docPhotos) {
      for (const [key, val] of Object.entries(job.survey.docPhotos)) {
        const scope = key === "idCopy" || key === "householdCopy" ? "id_doc" : "field";
        collect(val, scope);
      }
    }
    for (const entry of job.entries || []) {
      (entry.photos || []).forEach((p) => collect(p, "field"));
      if (entry.evidencePhotos) {
        Object.values(entry.evidencePhotos).forEach((arr) =>
          (arr || []).forEach((p) => collect(p, "field"))
        );
      }
    }
  }

  if (pending.length === 0) return false;
  for (const item of pending) {
    const uploadedUrl = await uploadDataUrlPhoto(item.url, item.scope);
    replaceDataUrlInDb(snapshot, item.url, uploadedUrl, item.scope);
    onUploaded(item.url, uploadedUrl, item.scope);
  }
  return true;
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
  staffDirectory: StaffDirectoryEntry[];
  assignablePeople: string[];
  availableTeams: string[];
  canonicalPersonId: (personRef?: string) => string;
  resolvePersonName: (personRef?: string) => string;
  matchesPerson: (personRef?: string, targetRef?: string) => boolean;
  reloadStaff: () => Promise<void>;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  conflictBackups: ConflictBackupEntry[];
  hasConflictBackup: boolean;
  downloadConflictBackup: (id?: string) => void;
  clearConflictBackup: (id?: string) => void;
  refreshFromServer: (silent?: boolean) => Promise<void>;
  resetWorkspace: (mode?: "blank" | "uninitialized") => Promise<void>;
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
  const tabId = useMemo(() => getTabId(accountName), [accountName]);
  const storageKey = useMemo(() => getStorageKey(accountName), [accountName]);
  const pendingPrefix = useMemo(
    () => (accountName ? `rixun-pending-sync:${accountName}:tab:` : ""),
    [accountName]
  );
  const legacyPendingKey = useMemo(
    () => (accountName ? `rixun-pending-sync:${accountName}` : ""),
    [accountName]
  );
  const pendingKey = useMemo(
    () => (accountName ? `${pendingPrefix}${tabId}` : ""),
    [accountName, pendingPrefix, tabId]
  );
  const heartbeatPrefix = useMemo(
    () => (accountName ? `rixun-tab-alive:${accountName}:` : ""),
    [accountName]
  );
  const heartbeatKey = useMemo(
    () => (accountName ? `${heartbeatPrefix}${tabId}` : ""),
    [accountName, heartbeatPrefix, tabId]
  );
  const backupKey = useMemo(
    () => (accountName ? `rixun-conflict-backup:${accountName}` : ""),
    [accountName]
  );

  const initialPending = useMemo(() => {
    if (!pendingKey) return null;
    try {
      const raw = localStorage.getItem(pendingKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        baseVersion?: number;
        baseGeneration?: number;
        pendingId?: string;
        initialize?: boolean;
        db?: OpsDatabase;
      };
      if (typeof parsed.baseVersion === "number" && parsed.db) {
        return {
          baseVersion: parsed.baseVersion,
          baseGeneration: typeof parsed.baseGeneration === "number" ? parsed.baseGeneration : 1,
          pendingId: typeof parsed.pendingId === "string" ? parsed.pendingId : "",
          initialize: Boolean(parsed.initialize),
          db: migrateLifecycle(parsed.db),
        };
      }
    } catch {
      // ignore corrupted pending queue
    }
    return null;
  }, [pendingKey]);

  const [db, setDb] = useState<OpsDatabase>(() => initialPending?.db || loadDatabase(storageKey));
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
          role: getAccountRole(),
          team: "",
          active: true,
          createdAt: 0,
        }
      : null
  );
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [ambiguousLegacyNames, setAmbiguousLegacyNames] = useState<string[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : accountName ? "syncing" : "synced"
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [conflictBackups, setConflictBackups] = useState<ConflictBackupEntry[]>(() =>
    readConflictBackupsFromStorage(backupKey)
  );
  const hasConflictBackup = conflictBackups.length > 0;
  const [modal, setModal] = useState<ModalState>({ type: "none" });
  const [toastMessage, setToastMessage] = useState<ToastMessage | null>(null);
  const [bulkSelection, setBulkSelection] = useState<Set<string>>(() => new Set());

  const dbRef = useRef<OpsDatabase>(db);
  const serverVersionRef = useRef<number>(initialPending?.baseVersion ?? 0);
  const serverGenerationRef = useRef<number>(initialPending?.baseGeneration ?? 1);
  const pendingBaseVersionRef = useRef<number | null>(initialPending?.baseVersion ?? null);
  const pendingBaseGenerationRef = useRef<number | null>(initialPending?.baseGeneration ?? null);
  const pendingIdRef = useRef<string>(initialPending?.pendingId ?? "");
  const pendingInitializeRef = useRef<boolean>(initialPending?.initialize ?? false);
  const serverUninitializedRef = useRef<boolean>(false);
  const dirtySeqRef = useRef<number>(initialPending ? 1 : 0);
  const inFlightRef = useRef<boolean>(false);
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
    (remoteDb: OpsDatabase, version: number, generation = serverGenerationRef.current, updatedAt?: number) => {
      const normalized = migrateLifecycle(remoteDb);
      serverVersionRef.current = version;
      serverGenerationRef.current = generation;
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

  const persistPending = useCallback(
    (
      baseVersion: number | null,
      baseGeneration: number | null,
      snapshot: OpsDatabase,
      expectedPendingId: string,
      initialize = false
    ) => {
      if (!pendingKey) return;
      try {
        if (baseVersion === null) {
          const existingRaw = localStorage.getItem(pendingKey);
          if (existingRaw) {
            try {
              const existing = JSON.parse(existingRaw) as { pendingId?: string };
              if (existing.pendingId && expectedPendingId && existing.pendingId !== expectedPendingId) {
                return;
              }
            } catch {
              // overwrite/remove unparseable queue entry
            }
            localStorage.removeItem(pendingKey);
          }
        } else {
          localStorage.setItem(
            pendingKey,
            JSON.stringify({
              tabId,
              savedAt: Date.now(),
              baseVersion,
              baseGeneration: baseGeneration ?? serverGenerationRef.current,
              pendingId: expectedPendingId,
              initialize,
              db: snapshot,
            })
          );
        }
      } catch {
        // ignore storage quota failure when synced
      }
    },
    [pendingKey, tabId]
  );

  const saveConflictBackupSnapshot = useCallback(
    (reason: string, latestDb: OpsDatabase): boolean => {
      if (!backupKey) return false;
      try {
        const current = readConflictBackupsFromStorage(backupKey);
        const entry: ConflictBackupEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          savedAt: Date.now(),
          reason,
          conflictedDb: latestDb,
        };
        const next = [...current, entry];
        writeConflictBackupsToStorage(backupKey, next);
        setConflictBackups(readConflictBackupsFromStorage(backupKey));
        return true;
      } catch {
        return false;
      }
    },
    [backupKey]
  );

  const downloadConflictBackup = useCallback(
    (targetId?: string) => {
      if (!backupKey) return;
      try {
        const list = readConflictBackupsFromStorage(backupKey);
        const payload = targetId ? list.find((item) => item.id === targetId) : list;
        if (!payload || (Array.isArray(payload) && payload.length === 0)) {
          showToast("当前没有待导出的冲突备份。");
          setConflictBackups(list);
          return;
        }
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
          type: "application/json;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `solar-ops-conflict-backup-${Date.now()}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showToast("已导出本地冲突备份 JSON，可用于核对或补录。");
      } catch {
        showToast("导出冲突备份失败，请检查浏览器权限。");
      }
    },
    [backupKey, showToast]
  );

  const clearConflictBackup = useCallback(
    (targetId?: string) => {
      if (!backupKey) return;
      try {
        if (!targetId) {
          localStorage.removeItem(backupKey);
          setConflictBackups([]);
        } else {
          const next = readConflictBackupsFromStorage(backupKey).filter(
            (item) => item.id !== targetId
          );
          writeConflictBackupsToStorage(backupKey, next);
          setConflictBackups(next);
        }
      } catch {
        // ignore
      }
      showToast(targetId ? "已删除该条冲突备份。" : "已清理全部本地冲突备份。");
    },
    [backupKey, showToast]
  );

  const recoverOrphanedPendingTabs = useCallback(async () => {
    if (!accountName || !pendingPrefix || (typeof navigator !== "undefined" && !navigator.onLine)) return;
    const runRecovery = async () => {
      const candidates: {
        storageKeyName: string;
        savedAt: number;
        baseVersion: number;
        baseGeneration: number;
        initialize: boolean;
        db: OpsDatabase;
      }[] = [];
      const nowMs = Date.now();
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const keyName = localStorage.key(i);
          if (!keyName) continue;
          const isLegacy = Boolean(legacyPendingKey && keyName === legacyPendingKey);
          const isTabKey = keyName.startsWith(pendingPrefix) && keyName !== pendingKey;
          if (!isLegacy && !isTabKey) continue;
          const raw = localStorage.getItem(keyName);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw) as {
              tabId?: string;
              savedAt?: number;
              baseVersion?: number;
              baseGeneration?: number;
              initialize?: boolean;
              db?: OpsDatabase;
            };
            if (typeof parsed.baseVersion !== "number" || !parsed.db) {
              localStorage.removeItem(keyName);
              continue;
            }
            if (isTabKey) {
              const ownerTabId = parsed.tabId || keyName.slice(pendingPrefix.length);
              const hbRaw = localStorage.getItem(`${heartbeatPrefix}${ownerTabId}`);
              const hbTs = hbRaw ? Number(hbRaw) : 0;
              if (hbTs && nowMs - hbTs <= 7000) {
                continue;
              }
            }
            candidates.push({
              storageKeyName: keyName,
              savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
              baseVersion: parsed.baseVersion,
              baseGeneration: typeof parsed.baseGeneration === "number" ? parsed.baseGeneration : 1,
              initialize: Boolean(parsed.initialize),
              db: migrateLifecycle(parsed.db),
            });
          } catch {
            localStorage.removeItem(keyName);
          }
        }
      } catch {
        return;
      }

      candidates.sort((a, b) => a.savedAt - b.savedAt);
      for (const item of candidates) {
        const snapshot = structuredClone(item.db);
        try {
          await materializeInlinePhotos(snapshot, (oldUrl, newUrl, scope) => {
            replaceDataUrlInDb(item.db, oldUrl, newUrl, scope);
          });
        } catch {
          return;
        }
        try {
          const res = await apiFetch("api/state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              baseVersion: item.baseVersion,
              baseGeneration: item.baseGeneration,
              initialize: item.initialize,
              db: snapshot,
            }),
          });
          if (res.ok) {
            const payload = (await res.json()) as {
              version: number;
              generation?: number;
              updatedAt: number;
            };
            localStorage.removeItem(item.storageKeyName);
            if (pendingBaseVersionRef.current === null && !inFlightRef.current) {
              applyRemoteDb(
                snapshot,
                payload.version,
                typeof payload.generation === "number" ? payload.generation : serverGenerationRef.current,
                payload.updatedAt
              );
              serverUninitializedRef.current = false;
            }
            continue;
          }
          if (res.status === 409 || res.status === 400 || res.status === 422 || res.status === 413) {
            const errBody = await res.json().catch(() => ({} as { error?: string }));
            const saved = saveConflictBackupSnapshot(
              errBody.error || `orphan_http_${res.status}`,
              snapshot
            );
            if (!saved) {
              setSyncStatus("error");
              showToast("浏览器存储空间不足，无法写入冲突备份；已保留原始离线待传记录，请清理空间后重试。");
              return;
            }
            localStorage.removeItem(item.storageKeyName);
            showToast("检测到已关闭标签页的未同步离线修改，已保存至冲突备份。");
            continue;
          }
          return;
        } catch {
          return;
        }
      }
    };

    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (locks?.request) {
      await locks.request(`solar-ops-recover:${accountName}`, async () => {
        await runRecovery();
      });
    } else {
      await runRecovery();
    }
  }, [
    accountName,
    applyRemoteDb,
    heartbeatPrefix,
    legacyPendingKey,
    pendingKey,
    pendingPrefix,
    saveConflictBackupSnapshot,
    showToast,
  ]);

  const flushPendingSync = useCallback(async () => {
    if (!accountName || inFlightRef.current || pendingBaseVersionRef.current === null) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncStatus("offline");
      return;
    }
    inFlightRef.current = true;
    setSyncStatus("syncing");
    try {
      while (pendingBaseVersionRef.current !== null) {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setSyncStatus("offline");
          return;
        }
        const sentBaseVersion = pendingBaseVersionRef.current;
        const sentBaseGeneration = pendingBaseGenerationRef.current ?? serverGenerationRef.current;
        const sentPendingId = pendingIdRef.current;
        const sentInitialize = pendingInitializeRef.current;
        const sentSeq = dirtySeqRef.current;
        const snapshot = structuredClone(dbRef.current);

        try {
          const uploadedAny = await materializeInlinePhotos(snapshot, (oldUrl, newUrl, scope) => {
            const latest = structuredClone(dbRef.current);
            replaceDataUrlInDb(latest, oldUrl, newUrl, scope);
            dbRef.current = latest;
            setDb(latest);
            try {
              localStorage.setItem(storageKey, JSON.stringify(latest));
            } catch {
              // ignore storage quota warning
            }
          });
          if (uploadedAny) {
            persistPending(sentBaseVersion, sentBaseGeneration, dbRef.current, sentPendingId, sentInitialize);
          }
        } catch {
          setSyncStatus("offline");
          return;
        }

        const res = await apiFetch("api/state", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            baseVersion: sentBaseVersion,
            baseGeneration: sentBaseGeneration,
            initialize: sentInitialize,
            db: snapshot,
          }),
        });

        if (res.ok) {
          const payload = (await res.json()) as {
            version: number;
            generation?: number;
            updatedAt: number;
          };
          serverVersionRef.current = payload.version;
          if (typeof payload.generation === "number") {
            serverGenerationRef.current = payload.generation;
          }
          pendingInitializeRef.current = false;
          serverUninitializedRef.current = false;
          setLastSyncedAt((payload.updatedAt || Math.floor(Date.now() / 1000)) * 1000);
          if (dirtySeqRef.current === sentSeq) {
            pendingBaseVersionRef.current = null;
            pendingBaseGenerationRef.current = null;
            pendingIdRef.current = "";
            persistPending(null, null, snapshot, sentPendingId, false);
            setSyncStatus("synced");
            return;
          }
          pendingBaseVersionRef.current = payload.version;
          pendingBaseGenerationRef.current = serverGenerationRef.current;
          persistPending(
            payload.version,
            serverGenerationRef.current,
            dbRef.current,
            sentPendingId,
            false
          );
          continue;
        }

        if (res.status === 400 || res.status === 413 || res.status === 422) {
          const errBody = (await res.json().catch(() => ({}))) as {
            error?: string;
            message?: string;
          };
          setSyncStatus("error");
          showToast(errBody.message || "提交校验未通过，未丢弃当前修改，请核对后重试。");
          return;
        }

        if (res.status === 409) {
          const conflict = (await res.json()) as {
            error?: string;
            version: number;
            generation?: number;
            initialized?: boolean;
            updatedAt?: number;
            db?: OpsDatabase | null;
          };
          const latestLocalDb = structuredClone(dbRef.current);
          const saved = saveConflictBackupSnapshot(conflict.error || "conflict", latestLocalDb);
          if (!saved) {
            setSyncStatus("error");
            showToast("浏览器存储空间不足，无法保存冲突备份；已保留当前页面修改，请清理空间后再同步。");
            return;
          }
          pendingBaseVersionRef.current = null;
          pendingBaseGenerationRef.current = null;
          pendingInitializeRef.current = false;
          pendingIdRef.current = "";
          persistPending(null, null, latestLocalDb, sentPendingId, false);
          const nextGen =
            typeof conflict.generation === "number" ? conflict.generation : serverGenerationRef.current;
          if (conflict.db) {
            serverUninitializedRef.current = false;
            applyRemoteDb(conflict.db, conflict.version, nextGen, conflict.updatedAt);
          } else if (conflict.error === "workspace_reset" || conflict.initialized === false) {
            serverUninitializedRef.current = true;
            applyRemoteDb(emptyDatabase(), conflict.version, nextGen, conflict.updatedAt);
          } else {
            serverGenerationRef.current = nextGen;
            if (typeof conflict.version === "number") {
              serverVersionRef.current = conflict.version;
            }
          }
          setSyncStatus("conflict");
          showToast(
            conflict.error === "workspace_reset"
              ? "工作区已被重置，未同步更改已保存至本地冲突备份。"
              : "其他设备已更新数据，已保留本地冲突备份并同步最新版本。"
          );
          return;
        }

        setSyncStatus("offline");
        return;
      }
    } catch {
      setSyncStatus("offline");
    } finally {
      inFlightRef.current = false;
    }
  }, [accountName, applyRemoteDb, persistPending, saveConflictBackupSnapshot, showToast, storageKey]);

  const hydratedRef = useRef(false);
  const modalTypeRef = useRef(modal.type);
  useEffect(() => {
    modalTypeRef.current = modal.type;
  }, [modal.type]);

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
      if (pendingBaseVersionRef.current !== null) {
        await flushPendingSync();
        if (pendingBaseVersionRef.current !== null) return;
      }
      const reqSeq = dirtySeqRef.current;
      try {
        if (silent && hydratedRef.current) {
          const verRes = await apiFetch("api/state/version");
          if (!verRes.ok) return;
          const verInfo = (await verRes.json()) as {
            initialized: boolean;
            version: number;
            generation?: number;
          };
          const verGen = typeof verInfo.generation === "number" ? verInfo.generation : 1;
          if (verInfo.version === serverVersionRef.current && verGen === serverGenerationRef.current) {
            return;
          }
        }
        const res = await apiFetch("api/state");
        if (!res.ok) return;
        const data = (await res.json()) as {
          initialized: boolean;
          version: number;
          generation?: number;
          updatedAt?: number;
          db?: OpsDatabase | null;
        };
        if (dirtySeqRef.current !== reqSeq || pendingBaseVersionRef.current !== null || inFlightRef.current) {
          return;
        }
        const dataGen = typeof data.generation === "number" ? data.generation : 1;
        if (
          dataGen < serverGenerationRef.current ||
          (dataGen === serverGenerationRef.current &&
            hydratedRef.current &&
            data.version < serverVersionRef.current)
        ) {
          return;
        }
        if (!data.initialized) {
          serverUninitializedRef.current = true;
          const isFirstEverBoot = data.version === 0 && dataGen === 1;
          if (isFirstEverBoot) {
            const initial = seedData();
            const newPendingId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
            serverVersionRef.current = data.version;
            serverGenerationRef.current = dataGen;
            dbRef.current = initial;
            setDb(initial);
            hydratedRef.current = true;
            dirtySeqRef.current += 1;
            pendingBaseVersionRef.current = data.version;
            pendingBaseGenerationRef.current = dataGen;
            pendingIdRef.current = newPendingId;
            pendingInitializeRef.current = true;
            persistPending(data.version, dataGen, initial, newPendingId, true);
            await flushPendingSync();
          } else {
            applyRemoteDb(emptyDatabase(), data.version, dataGen, data.updatedAt);
            hydratedRef.current = true;
            setSyncStatus("synced");
            if (!silent) showToast("当前工作区已重置为空白状态。");
          }
        } else if (data.db) {
          serverUninitializedRef.current = false;
          applyRemoteDb(data.db, data.version, dataGen, data.updatedAt);
          hydratedRef.current = true;
          setSyncStatus("synced");
          if (!silent) showToast("已同步云端最新数据");
        }
      } catch {
        if (!silent) showToast("同步失败，请检查网络连接。");
      }
    },
    [accountName, applyRemoteDb, flushPendingSync, persistPending, showToast]
  );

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
      const payload = (await res.json()) as { version: number; generation: number };
      const oldPendingId = pendingIdRef.current;
      pendingBaseVersionRef.current = null;
      pendingBaseGenerationRef.current = null;
      pendingInitializeRef.current = false;
      serverUninitializedRef.current = mode === "uninitialized";
      pendingIdRef.current = "";
      dirtySeqRef.current += 1;
      persistPending(null, null, dbRef.current, oldPendingId, false);
      applyRemoteDb(emptyDatabase(), payload.version, payload.generation);
      hydratedRef.current = true;
      setSyncStatus("synced");
      showToast(mode === "blank" ? "已重置为空白生产工作区。" : "工作区已清空为未初始化状态。");
    },
    [accountName, applyRemoteDb, persistPending, showToast]
  );

  const saveChange = useCallback(
    <T,>(mutator: (draft: OpsDatabase) => T): T => {
      const base = structuredClone(dbRef.current);
      const result = mutator(base);
      try {
        localStorage.setItem(storageKey, JSON.stringify(base));
      } catch {
        if (!accountName) {
          throw new Error("浏览器存储空间不足或写入受限。请减少照片数量后重试。");
        }
      }
      dirtySeqRef.current += 1;
      if (pendingBaseVersionRef.current === null) {
        pendingBaseVersionRef.current = serverVersionRef.current;
        pendingBaseGenerationRef.current = serverGenerationRef.current;
        pendingInitializeRef.current = serverUninitializedRef.current;
        pendingIdRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      }
      dbRef.current = base;
      setDb(base);
      if (accountName) {
        persistPending(
          pendingBaseVersionRef.current,
          pendingBaseGenerationRef.current,
          base,
          pendingIdRef.current,
          pendingInitializeRef.current
        );
        void flushPendingSync();
      }
      return result;
    },
    [accountName, flushPendingSync, persistPending, storageKey]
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

  // Tab heartbeat + cross-tab localStorage changes
  useEffect(() => {
    if (!heartbeatKey) return;
    const beat = () => {
      try {
        localStorage.setItem(heartbeatKey, String(Date.now()));
      } catch {
        // ignore quota errors on heartbeat
      }
    };
    const clearBeat = () => {
      try {
        localStorage.removeItem(heartbeatKey);
      } catch {
        // ignore
      }
    };
    beat();
    const hbTimer = window.setInterval(beat, 3000);
    window.addEventListener("pagehide", clearBeat);
    window.addEventListener("beforeunload", clearBeat);
    return () => {
      window.clearInterval(hbTimer);
      window.removeEventListener("pagehide", clearBeat);
      window.removeEventListener("beforeunload", clearBeat);
    };
  }, [heartbeatKey]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === backupKey) {
        setConflictBackups(readConflictBackupsFromStorage(backupKey));
        return;
      }
      if (event.key !== storageKey || !event.newValue || pendingBaseVersionRef.current !== null) return;
      try {
        const nextDb = migrateLifecycle(JSON.parse(event.newValue) as OpsDatabase);
        dbRef.current = nextDb;
        setDb(nextDb);
      } catch {
        // ignore
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [backupKey, storageKey]);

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
      void (async () => {
        await flushPendingSync();
        await recoverOrphanedPendingTabs();
        resumeOffline();
        await refreshFromServer(true);
        await reloadStaff();
      })();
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
  }, [flushPendingSync, recoverOrphanedPendingTabs, refreshFromServer, reloadStaff, resumeOffline]);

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
      if (!cancelled && pendingBaseVersionRef.current !== null) {
        await flushPendingSync();
      }
      if (!cancelled) await recoverOrphanedPendingTabs();
      if (!cancelled) {
        await refreshFromServer(true);
      }
      if (!cancelled && (hydratedRef.current || pendingBaseVersionRef.current !== null) && !initOnceRef.current) {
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
      if (modalTypeRef.current === "none") {
        void refreshFromServer(true);
        void reloadStaff();
      }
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
  }, [accountName, generatePlans, recoverOrphanedPendingTabs, refreshFromServer, reloadStaff, resumeOffline]);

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

  const ambiguousNameSet = useMemo(() => new Set(ambiguousLegacyNames), [ambiguousLegacyNames]);

  const staffDirectory = useMemo<StaffDirectoryEntry[]>(() => {
    const roleLabelMap: Record<PlatformUser["role"], string> = {
      admin: "管理员",
      dispatcher: "调度员",
      field: "现场工程",
    };
    const byId = new Map<string, StaffDirectoryEntry>();
    const uniqueNameToUsername = new Map<string, string | null>();
    for (const s of staffList) {
      const name = (s.displayName || s.username).trim();
      byId.set(s.username, {
        id: s.username,
        name,
        roleLabel: roleLabelMap[s.role] || "现场工程",
        team: s.team || "",
        username: s.username,
      });
      if (ambiguousNameSet.has(name)) {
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

  const assignablePeople = useMemo(
    () => staffDirectory.map((item) => item.id),
    [staffDirectory]
  );

  const availableTeams = useMemo(() => {
    const set = new Set<string>(buildTeams);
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
  }, [staffList, db.construction, db.stockMoves]);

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
  const reminders = useMemo(() => computeReminders(db), [db]);
  const stockBalance = useMemo(() => computeStockBalance(db), [db]);
  const stockAlerts = useMemo(() => computeStockAlerts(db), [db]);

  const value = useMemo<OpsContextValue>(
    () => ({
      db,
      accountName,
      currentUser,
      staffDirectory,
      assignablePeople,
      availableTeams,
      canonicalPersonId,
      resolvePersonName,
      matchesPerson,
      reloadStaff,
      syncStatus,
      lastSyncedAt,
      conflictBackups,
      hasConflictBackup,
      downloadConflictBackup,
      clearConflictBackup,
      refreshFromServer,
      resetWorkspace,
      tech: tech || assignablePeople[0] || currentUser?.username || "",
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
      staffDirectory,
      assignablePeople,
      availableTeams,
      canonicalPersonId,
      resolvePersonName,
      matchesPerson,
      reloadStaff,
      syncStatus,
      lastSyncedAt,
      conflictBackups,
      hasConflictBackup,
      downloadConflictBackup,
      clearConflictBackup,
      refreshFromServer,
      resetWorkspace,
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

export function useStaffOptions(): { value: string; label: string }[] {
  const { staffDirectory } = useOps();
  const { t } = useI18n();
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of staffDirectory) {
      counts.set(entry.name, (counts.get(entry.name) || 0) + 1);
    }
    return staffDirectory.map((entry) => ({
      value: entry.id,
      label:
        entry.username && (counts.get(entry.name) || 0) > 1
          ? `${t(entry.name)} (@${entry.username})`
          : t(entry.name),
    }));
  }, [staffDirectory, t]);
}
