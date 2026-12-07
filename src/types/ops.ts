export type Language = "zh-CN" | "en" | "th";

export type TicketStatus =
  | "new"
  | "assigned"
  | "working"
  | "paused"
  | "review"
  | "done"
  | "cancelled";

export type Priority = "普通" | "高" | "紧急";

export type SiteState = "在管" | "待移交" | "暂停" | "终止服务";

export type BadgeTone =
  | "emerald"
  | "sky"
  | "amber"
  | "rose"
  | "violet"
  | "teal"
  | "slate";

export interface Equipment {
  model: string;
  serial: string;
  warranty: string;
}

export interface ServiceTerm {
  start: string;
  end: string;
  source: string;
}

export interface Site {
  id: string;
  name: string;
  region: string;
  type: string;
  capacity: number;
  lat: number | null;
  lng: number | null;
  owner: string;
  access: string;
  state: SiteState;
  date: string;
  contact: string;
  phone: string;
  address: string;
  equipment: Equipment[];
  service?: ServiceTerm;
}

export interface TicketLogEntry {
  label: string;
  at: string;
}

export interface Ticket {
  id: string;
  uid?: string;
  siteId: string;
  title: string;
  type: string;
  priority: Priority;
  status: TicketStatus;
  resumeStatus?: TicketStatus;
  owner: string;
  due: string;
  description: string;
  created: string;
  source: string;
  checks: string[];
  results?: string[];
  photos?: string[];
  review: boolean;
  log: TicketLogEntry[];
  notes: string;
  completed: string;
  parent?: string;
  planId?: string;
  occurrence?: string;
  offline?: { alert: boolean };
  followupNeeded?: boolean;
}

export interface Plan {
  id: string;
  siteId: string;
  name: string;
  cycle: number;
  mode: string;
  date: string;
  owner: string;
  template: string;
  active: boolean;
  linked?: number;
}

export interface InspectionTemplate {
  id: string;
  name: string;
  type: string;
  items: string[];
}

export interface PartUsage {
  id: string;
  date: string;
  siteId: string;
  ticketId: string;
  name: string;
  amount: number;
  unit: string;
  actor: string;
  notes: string;
}

export interface EquipmentReplacement {
  id: string;
  siteId: string;
  model: string;
  serial: string;
  warranty: string;
  oldSerial: string;
  notes: string;
  date: string;
  ticketId: string;
}

export interface ConstructionSurvey {
  meter: string;
  date: string;
  notes: string;
  docs: Record<string, boolean>;
  docPhotos?: Record<string, string>;
}

export interface ConstructionStageEntry {
  stage: number;
  date: string;
  author: string;
  notes: string;
  photos: string[];
  evidence: string[];
  evidencePhotos?: Record<string, string[]>;
  sample?: boolean;
  updated?: string;
  version?: number;
}

export interface PlatformUser {
  username: string;
  displayName: string;
  role: "admin" | "dispatcher" | "field" | "surveyor";
  team: string;
  active: boolean;
  createdAt: number;
}

export interface ConstructionJob {
  siteId: string;
  stage: number;
  team: string;
  installDate: string;
  kitId: string;
  surveyor?: string;
  surveyLocked?: boolean;
  survey: ConstructionSurvey;
  entries: ConstructionStageEntry[];
  handoff: { date: string; owner: string } | null;
}

export interface Sku {
  id: string;
  model: string;
  unit: string;
  min: number;
}

export interface StockMoveLine {
  sku: string;
  qty: number;
}

export interface StockMove {
  id: string;
  date: string;
  installDate?: string;
  createdAt?: string;
  type: "期初" | "入库" | "出库";
  operator: string;
  team?: string;
  siteIds?: string[];
  lines: StockMoveLine[];
  notes: string;
}

export interface OpsDatabase {
  sites: Site[];
  tickets: Ticket[];
  plans: Plan[];
  templates: InspectionTemplate[];
  parts: PartUsage[];
  replacements: EquipmentReplacement[];
  construction: ConstructionJob[];
  skus: Sku[];
  stockMoves: StockMove[];
  lifecycleVersion?: number;
}

export interface WorkDraft {
  version?: number;
  ticketUid?: string;
  notes: string;
  photos: string[];
  alert: boolean;
  results: string[];
}

export interface ReminderItem {
  id: string;
  label: string;
  description: string;
  href: string;
  tone: BadgeTone;
  badge: string;
}

export interface MapItem {
  site: Site;
  tasks: Ticket[];
  distance: number | null;
  project?: ConstructionJob;
  shade?: BadgeTone;
}
