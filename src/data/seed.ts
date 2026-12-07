import type {
  BadgeTone,
  ConstructionJob,
  OpsDatabase,
  Plan,
  Priority,
  ServiceTerm,
  Site,
  Sku,
  StockMove,
  Ticket,
  TicketStatus,
} from "@/types/ops";

export const people = ["林伟", "阿南", "苏帕", "纳林"] as const;
export const teams = ["调度负责人", "现场技师", "现场技师", "现场技师"] as const;
export const siteTypes = ["农户屋顶", "住宅屋顶", "工商业屋顶", "地面电站"] as const;
export const ticketTypes = [
  "故障维修",
  "定期巡检",
  "组件清洗",
  "专项检查",
  "设备更换",
  "临时任务",
] as const;

export const statusLabels: Record<TicketStatus, string> = {
  new: "待派单",
  assigned: "待上门",
  working: "处理中",
  paused: "已暂缓",
  review: "待验收",
  done: "已完成",
  cancelled: "已取消",
};

export const statusColors: Record<TicketStatus, BadgeTone> = {
  new: "amber",
  assigned: "sky",
  working: "sky",
  paused: "slate",
  review: "violet",
  done: "emerald",
  cancelled: "slate",
};

export const priorityColors: Record<Priority, BadgeTone> = {
  普通: "slate",
  高: "amber",
  紧急: "rose",
};

export const thailand = "Asia/Bangkok";

export const today = new Intl.DateTimeFormat("sv-SE", {
  timeZone: thailand,
  dateStyle: "short",
}).format(new Date());

export function dayShift(date: string, days: number): string {
  const time = new Date(date + "T12:00:00Z");
  time.setUTCDate(time.getUTCDate() + Number(days));
  return time.toISOString().slice(0, 10);
}

export function d(days: number): string {
  return dayShift(today, days);
}

export const now = (): string => new Date().toISOString();

export const defaultChecks = [
  "检查组件外观与积灰",
  "查看逆变器运行与告警",
  "检查线缆、接头和固定件",
  "核对接地与现场防护",
];

export const buildStages: { label: string; color: BadgeTone; evidence: string[] }[] = [
  { label: "未施工", color: "slate", evidence: ["材料到场", "现场准备"] },
  { label: "施工中", color: "sky", evidence: ["施工过程", "组件阵列", "逆变器与汇流箱接线"] },
  { label: "施工完成", color: "teal", evidence: ["系统调试完成", "施工完工"] },
  { label: "双向电表安装完成", color: "violet", evidence: ["双向电表及铭牌"] },
  { label: "并网手续提交完成", color: "amber", evidence: ["并网提交凭证（演示）"] },
  { label: "并网审核通过", color: "emerald", evidence: ["并网审核通过凭证（演示）"] },
];

export const buildTeams = ["一队 · 华欣", "二队 · 七岩", "三队 · 碧武里"] as const;

export const surveyEvidence: [string, string][] = [
  ["idCopy", "身份证复印件"],
  ["householdCopy", "户口本复印件"],
  ["frontPhoto", "房屋正面照片"],
  ["doorPhoto", "门牌号照片"],
];

export const demoKits = [
  {
    id: "house-6",
    name: "6 kWp 屋顶套件",
    capacity: 6,
    amounts: { "PV-550": 11, "INV-6": 1, "BOX-2": 1, "KIT-R": 1 } as Record<string, number>,
  },
  {
    id: "house-10",
    name: "10 kWp 屋顶套件",
    capacity: 10,
    amounts: { "PV-550": 18, "INV-10": 1, "BOX-2": 1, "KIT-R": 2 } as Record<string, number>,
  },
];

export const seedSkus: Sku[] = [
  { id: "PV-550", model: "550 W 光伏组件", unit: "块", min: 42 },
  { id: "INV-6", model: "6 kW 并网逆变器", unit: "台", min: 3 },
  { id: "INV-10", model: "10 kW 并网逆变器", unit: "台", min: 2 },
  { id: "BOX-2", model: "双路直流汇流箱", unit: "台", min: 4 },
  { id: "KIT-R", model: "屋顶支架及紧固件", unit: "套", min: 12 },
];

export function serviceDays(start: string, end: string): number {
  return Math.round(
    (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000
  );
}

export function serviceEnd(start: string): string {
  const [year, month, day] = start.split("-").map(Number);
  const endYear = year + 7;
  const lastDay = new Date(Date.UTC(endYear, month, 0)).getUTCDate();
  return [
    String(endYear).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(Math.min(day, lastDay)).padStart(2, "0"),
  ].join("-");
}

export function makeService(start: string, source: string): ServiceTerm {
  return { start, end: serviceEnd(start), source };
}

export function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) return false;
  return new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date;
}

const baseSites: [string, string, string, number, number, number, string, number, string][] = [
  ["华欣北 · 班诺屋顶", "巴蜀府", "农户屋顶", 12.8, 12.688, 99.955, "阿南", 60, "Demo 闸门外停车，沿左侧步道到配电箱。"],
  ["七岩 · 南塔合作社", "碧武里府", "工商业屋顶", 48, 12.789, 99.944, "阿南", -8, "入口在主路西侧，先到值班室登记。"],
  ["华欣 · 椰林农场", "巴蜀府", "农户屋顶", 10, 12.627, 99.921, "苏帕", 199, "小桥前转入农场便道。"],
  ["班武里 · 河畔农舍", "巴蜀府", "农户屋顶", 8.6, 12.396, 99.902, "苏帕", 400, ""],
  ["大城 · 东仓库", "大城府", "工商业屋顶", 120, 14.354, 100.587, "纳林", 25, ""],
  ["曼谷西 · 榕树屋顶", "曼谷", "住宅屋顶", 7.2, 13.792, 100.424, "林伟", 730, ""],
  ["清迈 · 湄林家庭农场", "清迈府", "农户屋顶", 11.4, 18.907, 98.931, "纳林", 86, ""],
  ["华欣西 · 松林小站", "巴蜀府", "地面电站", 72, 12.678, 99.894, "阿南", 460, ""],
  ["七岩 · 蓝门农户", "碧武里府", "农户屋顶", 9.5, 12.738, 99.965, "阿南", 171, ""],
  ["碧武里 · 北岸工坊", "碧武里府", "工商业屋顶", 64, 13.087, 99.963, "林伟", 360, ""],
  ["曼谷北 · 集配屋顶", "曼谷", "工商业屋顶", 150, 13.901, 100.57, "纳林", 170, ""],
  ["清迈 · 黎明农舍", "清迈府", "农户屋顶", 8.4, 18.728, 98.958, "苏帕", 240, ""],
];

function buildSeedSites(): Site[] {
  const sites: Site[] = baseSites.map(
    ([name, region, type, capacity, lat, lng, owner, warranty, access], index) => ({
      id: "PV-" + String(index + 1).padStart(4, "0"),
      name,
      region,
      type,
      capacity,
      lat,
      lng,
      owner,
      access,
      state: index === 10 ? "暂停" : "在管",
      date: d(-400 - 7 * index),
      contact: "演示联系人 " + (index + 1),
      phone: "",
      address: region + "（演示定位）",
      equipment: [
        {
          model: capacity > 25 ? "并网逆变器 30 kW" : "并网逆变器 8 kW",
          serial: "DEMO-INV-" + (1001 + index),
          warranty: d(warranty),
        },
      ],
    })
  );

  for (let index = 12; index < 1248; index++) {
    const source = sites[index % baseSites.length];
    const number = index + 1;
    const lat = (source.lat ?? 13.7) + (Math.sin(number * 2.7) * ((number % 31) + 2)) / 470;
    const lng = (source.lng ?? 100.5) + (Math.cos(number * 3.4) * ((number % 37) + 2)) / 430;
    sites.push({
      ...source,
      id: "PV-" + String(number).padStart(4, "0"),
      name: source.region + " · 演示站 " + number,
      contact: "",
      access: "",
      equipment: [],
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      state: number % 19 === 0 ? "暂停" : "在管",
    });
  }
  return sites;
}

function buildSeedTickets(sites: Site[]): Ticket[] {
  const [hua, cha, farm, river, warehouse, city, mai, pine, blue, north] = sites;
  const initialTickets: [Site, string, string, Priority, TicketStatus, string, number, string][] = [
    [hua, "逆变器离线告警", "故障维修", "紧急", "new", "", 0, "电话报修，逆变器屏幕提示故障，需到现场排查。"],
    [cha, "屋顶组件季度巡检", "定期巡检", "普通", "assigned", "阿南", 0, "检查组件、逆变器和接地，完成检查清单。"],
    [farm, "组件表面积灰清洗", "组件清洗", "普通", "working", "苏帕", 0, "客户反馈树荫旁组件积灰较明显。"],
    [warehouse, "配电箱异响排查", "故障维修", "高", "review", "纳林", 0, "已紧固端子，等待负责人验收。"],
    [river, "周期巡检", "定期巡检", "普通", "assigned", "苏帕", -2, "重点检查支架和接地。"],
    [city, "逆变器间歇停机", "故障维修", "高", "new", "", 1, "电话反馈傍晚偶尔停机，现场确认告警记录。"],
    [pine, "组件支架专项检查", "专项检查", "普通", "assigned", "阿南", 1, "雨季后检查地面支架。"],
    [blue, "季度巡检", "定期巡检", "普通", "assigned", "阿南", 3, "检查组件外观及配电箱。"],
    [north, "更换直流连接器", "设备更换", "高", "paused", "林伟", -1, "等待替换件到货后继续。"],
    [mai, "例行清洁", "组件清洗", "普通", "assigned", "纳林", 4, "上午到场。"],
    [cha, "配电柜接线复查", "专项检查", "普通", "done", "阿南", -1, "完成接线及绝缘检查。"],
    [hua, "定期巡检", "定期巡检", "普通", "done", "阿南", -4, "组件、线缆和逆变器检查正常。"],
    [farm, "门口引线固定", "故障维修", "普通", "done", "苏帕", -3, "引线已重新固定。"],
    [pine, "巡检组件固定件", "定期巡检", "普通", "done", "阿南", -5, "支架及固定件检查通过。"],
    [warehouse, "工商业屋顶巡检", "定期巡检", "普通", "done", "纳林", -6, "清理了配电箱周围异物。"],
    [blue, "接线盒防水检查", "专项检查", "普通", "done", "阿南", -2, "确认封装与防水。"],
    [city, "例行清洗", "组件清洗", "普通", "done", "林伟", -3, "清洗完成，现场已复位。"],
    [river, "组件清洗", "组件清洗", "普通", "done", "苏帕", -6, "完成清洗。"],
  ];

  return initialTickets.map(
    ([site, title, type, priority, status, owner, when, description], index) => {
      const createdAt = d(Math.min(when, 0) - 2);
      const historyAt = status === "done" ? d(when) : createdAt;
      return {
        id: "WO-" + (1048 - index),
        siteId: site.id,
        title,
        type,
        priority,
        status,
        owner,
        due: d(when),
        description,
        created: createdAt,
        source: type === "定期巡检" ? "巡检计划" : "人工登记",
        checks: type === "定期巡检" ? [...defaultChecks] : [],
        review: status === "review" || priority === "紧急",
        log: [{ label: status === "done" ? "检修归档" : "工单已登记", at: historyAt }],
        notes: status === "done" || status === "review" ? description : "",
        completed: status === "done" ? d(when) : "",
      };
    }
  );
}

export function seedData(): OpsDatabase {
  const sites = buildSeedSites();
  const [, cha, farm, , warehouse, , , pine] = sites;
  const tickets = buildSeedTickets(sites);
  tickets[1].planId = "PL-01";
  tickets[1].occurrence = today;

  const plans: Plan[] = [
    { id: "PL-01", siteId: cha.id, name: "七岩合作社季度巡检", cycle: 90, mode: "固定周期", date: d(0), owner: "阿南", template: "TP-01", active: true, linked: 1047 },
    { id: "PL-02", siteId: farm.id, name: "椰林农场组件清洗", cycle: 30, mode: "滚动周期", date: d(4), owner: "苏帕", template: "TP-02", active: true },
    { id: "PL-03", siteId: warehouse.id, name: "大城东仓库季度巡检", cycle: 90, mode: "固定周期", date: d(10), owner: "纳林", template: "TP-01", active: true },
    { id: "PL-04", siteId: pine.id, name: "松林小站专项巡检", cycle: 180, mode: "固定周期", date: d(29), owner: "阿南", template: "TP-01", active: true },
  ];

  const templates = [
    { id: "TP-01", name: "光伏站点标准巡检", type: "定期巡检", items: [...defaultChecks] },
    {
      id: "TP-02",
      name: "组件清洗",
      type: "组件清洗",
      items: ["确认作业条件与现场防护", "清洗组件表面", "检查清洗后组件及现场"],
    },
  ];

  const parts = [
    { id: "PT-01", date: d(-3), siteId: farm.id, ticketId: "WO-1036", name: "线缆固定夹", amount: 4, unit: "个", actor: "苏帕", notes: "替换老化固定夹" },
    { id: "PT-02", date: d(-1), siteId: cha.id, ticketId: "WO-1038", name: "防水接头", amount: 2, unit: "个", actor: "阿南", notes: "屋顶配电柜维护" },
  ];

  return migrateLifecycle({
    sites,
    tickets,
    plans,
    templates,
    parts,
    replacements: [],
    construction: [],
    skus: [],
    stockMoves: [],
  });
}

export function migrateLifecycle(data: OpsDatabase): OpsDatabase {
  // Normalize initial created/log mismatch if an older cached seed existed
  for (const ticket of data.tickets || []) {
    if (
      ticket.log?.length === 1 &&
      ticket.log[0].label === "工单已登记" &&
      ticket.created &&
      ticket.log[0].at &&
      ticket.log[0].at !== ticket.created &&
      dayShift(ticket.created, 1) === ticket.log[0].at
    ) {
      ticket.log[0].at = ticket.created;
    }
  }

  // Compensate stuck active recurring plans whose current occurrence already has a completed ticket
  for (const plan of data.plans || []) {
    if (!plan.active) continue;
    const completedForCurrent = (data.tickets || []).find(
      (tk) => tk.planId === plan.id && tk.occurrence === plan.date && tk.status === "done"
    );
    if (completedForCurrent) {
      plan.date = dayShift(
        plan.mode === "固定周期" ? completedForCurrent.occurrence! : completedForCurrent.completed || today,
        plan.cycle
      );
    }
  }

  if (!data.lifecycleVersion || data.lifecycleVersion < 1) {
    const tracks: [string, string, number, number, number, number, string, number][] = [
      ["金穗农舍", "巴蜀府", 12.702, 99.908, 0, 0, "house-6", 0],
      ["南田屋顶", "碧武里府", 12.782, 99.917, 0, 1, "house-10", 0],
      ["莲塘农户", "巴蜀府", 12.659, 99.883, 0, 0, "house-6", 1],
      ["沙堤住户", "碧武里府", 12.752, 99.967, 1, 1, "house-6", -1],
      ["芒果园屋顶", "碧武里府", 13.006, 99.923, 2, 2, "house-10", -6],
      ["青竹小屋", "巴蜀府", 12.684, 99.918, 3, 0, "house-6", -12],
      ["风铃农舍", "碧武里府", 12.82, 99.924, 4, 1, "house-10", -18],
      ["朝露屋顶", "碧武里府", 12.907, 99.956, 5, 2, "house-6", -24],
      ["雨树住户", "巴蜀府", 12.618, 99.92, 5, 0, "house-10", -32],
    ];

    const knownIds = new Set(data.sites.map((site) => site.id));
    const jobs: ConstructionJob[] = tracks.map(([name, region, lat, lng, stage, team, kitId, visit], index) => {
      let suffix = 1301 + index;
      while (knownIds.has("PV-" + suffix)) suffix += tracks.length;
      const siteId = "PV-" + suffix;
      knownIds.add(siteId);
      const kit = demoKits.find((entry) => entry.id === kitId)!;
      const transferred = index === tracks.length - 1;
      data.sites.push({
        id: siteId,
        name,
        region,
        type: "农户屋顶",
        capacity: kit.capacity,
        lat,
        lng,
        owner: transferred ? "阿南" : "",
        access: "沿示例道路从南侧入户。",
        state: transferred ? "在管" : "待移交",
        date: stage >= 2 ? d(visit + 1) : "",
        contact: "演示住户 " + (index + 1),
        phone: "",
        address: region + "（演示定位）",
        equipment: [],
        ...(transferred ? { service: makeService(d(-8), "施工移交") } : {}),
      });

      const entries = Array.from({ length: stage + 1 }, (_, position) => ({
        stage: position,
        date: d(Math.min(0, visit + position)),
        author: buildTeams[team],
        notes: position === stage ? "本户已更新当前阶段，可查看对应现场留档。" : "已确认本阶段进度。",
        photos: [],
        evidence: position ? [buildStages[position].evidence[0]] : [],
      }));

      return {
        siteId,
        stage,
        team: buildTeams[team],
        installDate: d(visit),
        kitId,
        survey: {
          meter: "DEMO-MTR-" + (index + 301),
          date: d(Math.min(-1, visit - 2)),
          notes: "现场确认屋面和入户位置。",
          docs: Object.fromEntries(surveyEvidence.map(([key]) => [key, true])),
        },
        entries,
        handoff: transferred ? { date: d(-8), owner: "阿南" } : null,
      };
    });

    const baseStock = [168, 12, 1, 20, 10];
    const moves: StockMove[] = seedSkus.map((sku, index) => ({
      id: "MV-" + (index + 1),
      date: d(-40),
      type: "期初",
      operator: "林伟",
      lines: [{ sku: sku.id, qty: baseStock[index] }],
      notes: "虚构库存期初结存",
    }));

    moves.push({
      id: "MV-6",
      date: d(-3),
      type: "入库",
      operator: "林伟",
      lines: [
        { sku: "PV-550", qty: 56 },
        { sku: "INV-6", qty: 6 },
      ],
      notes: "演示采购入库",
    });

    for (const job of jobs.filter((entry) => entry.stage > 0)) {
      const kit = demoKits.find((entry) => entry.id === job.kitId)!;
      for (const [sku, qty] of Object.entries(kit.amounts)) {
        const opening = moves.find((entry) => entry.type === "期初" && entry.lines[0].sku === sku);
        if (opening) opening.lines[0].qty += qty;
      }
      moves.push({
        id: "MV-" + (moves.length + 1),
        date: job.installDate,
        type: "出库",
        operator: "林伟",
        team: job.team,
        siteIds: [job.siteId],
        lines: Object.entries(kit.amounts).map(([sku, qty]) => ({ sku, qty })),
        notes: "演示安装发料",
      });
    }

    data.construction = jobs;
    data.skus = structuredClone(seedSkus);
    data.stockMoves = moves.reverse();

    for (const [index, start] of [
      [0, dayShift(today, -400)],
      [1, dayShift(today, -505)],
      [2, dayShift(today, -600)],
      [7, dayShift(today, -2500)],
      [8, dayShift(today, -2600)],
    ] as const) {
      const site = data.sites.find((entry) => entry.id === "PV-" + String(index + 1).padStart(4, "0"));
      if (site && !site.service) site.service = makeService(start, "演示补录");
    }
    data.lifecycleVersion = 1;
  }

  if ((data.lifecycleVersion ?? 1) < 2) {
    // 1. Populate 7-year O&M service terms for all active sites lacking one
    data.sites.forEach((site, idx) => {
      if (site.state === "在管" && !site.service) {
        const bucket = idx % 22;
        const daysAgo =
          bucket === 0
            ? 2565 + ((idx * 11) % 135) // expired (~4.5%)
            : bucket === 1
              ? 2475 + ((idx * 13) % 72) // expiring within 90 days (~4.5%)
              : 120 + ((idx * 89) % 2230); // in active term (~91%)
        site.service = makeService(dayShift(today, -daysAgo), "合同起算");
      }
    });

    // 2. Populate realistic documentary field photos across construction stages & surveys
    const stagePhotoMap: Record<number, string[]> = {
      0: ["./photos/materials-delivery.jpg"],
      1: ["./photos/roof-install.jpg", "./photos/materials-delivery.jpg"],
      2: ["./photos/inverter-wiring.jpg", "./photos/roof-install.jpg"],
      3: ["./photos/bidirectional-meter.jpg"],
      4: ["./photos/bidirectional-meter.jpg", "./photos/inverter-wiring.jpg"],
      5: ["./photos/roof-install.jpg", "./photos/inverter-wiring.jpg"],
    };

    for (const job of data.construction || []) {
      if (job.survey && !job.survey.docPhotos) {
        job.survey.docPhotos = {
          frontPhoto: "./photos/house-front.jpg",
          doorPhoto: "./photos/house-number.jpg",
        };
      }
      for (const entry of job.entries || []) {
        if ((!entry.photos || entry.photos.length === 0) && stagePhotoMap[entry.stage]) {
          entry.photos = [...stagePhotoMap[entry.stage]];
        }
      }
    }

    // 3. Populate realistic field photos on seeded review & completed tickets
    for (const ticket of data.tickets || []) {
      if ((ticket.status === "review" || ticket.status === "done") && (!ticket.photos || ticket.photos.length === 0)) {
        if (ticket.type === "设备更换") {
          ticket.photos = ["./photos/bidirectional-meter.jpg"];
        } else if (ticket.type === "故障维修" || ticket.type === "专项检查") {
          ticket.photos = ["./photos/inverter-wiring.jpg"];
        } else {
          ticket.photos = ["./photos/roof-install.jpg", "./photos/inverter-wiring.jpg"];
        }
      }
    }

    data.lifecycleVersion = 2;
  }

  return data;
}
