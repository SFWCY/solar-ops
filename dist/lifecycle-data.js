"use strict";

const buildStages = [
  { label: "未施工", color: "slate", evidence: ["材料到场", "现场准备"] },
  { label: "施工中", color: "blue", evidence: ["施工过程", "组件阵列", "逆变器与汇流箱接线"] },
  { label: "施工完成", color: "teal", evidence: ["系统调试完成", "施工完工"] },
  { label: "双向电表安装完成", color: "purple", evidence: ["双向电表及铭牌"] },
  { label: "并网手续提交完成", color: "orange", evidence: ["并网提交凭证（演示）"] },
  { label: "并网审核通过", color: "green", evidence: ["并网审核通过凭证（演示）"] },
];
const buildTeams = ["一队 · 华欣", "二队 · 七岩", "三队 · 碧武里"];
const surveyEvidence = [
  ["idCopy", "身份证复印件"], ["householdCopy", "户口本复印件"],
  ["frontPhoto", "房屋正面照片"], ["doorPhoto", "门牌号照片"],
];
const demoKits = [
  { id: "house-6", name: "6 kWp 屋顶套件", capacity: 6, amounts: { "PV-550": 11, "INV-6": 1, "BOX-2": 1, "KIT-R": 1 } },
  { id: "house-10", name: "10 kWp 屋顶套件", capacity: 10, amounts: { "PV-550": 18, "INV-10": 1, "BOX-2": 1, "KIT-R": 2 } },
];
const seedSkus = [
  { id: "PV-550", model: "550 W 光伏组件", unit: "块", min: 42 },
  { id: "INV-6", model: "6 kW 并网逆变器", unit: "台", min: 3 },
  { id: "INV-10", model: "10 kW 并网逆变器", unit: "台", min: 2 },
  { id: "BOX-2", model: "双路直流汇流箱", unit: "台", min: 4 },
  { id: "KIT-R", model: "屋顶支架及紧固件", unit: "套", min: 12 },
];
const serviceDays = (start, end) => Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86400000);
function serviceEnd(start) {
  const [year, month, day] = start.split("-").map(Number);
  const endYear = year + 7;
  const lastDay = new Date(Date.UTC(endYear, month, 0)).getUTCDate();
  return [String(endYear).padStart(4, "0"), String(month).padStart(2, "0"), String(Math.min(day, lastDay)).padStart(2, "0")].join("-");
}
function makeService(start, source) {
  return { start, end: serviceEnd(start), source };
}
function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) return false;
  return new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date;
}
function migrateLifecycle(data) {
  if (data.lifecycleVersion === 1) return data;
  const tracks = [
    ["金穗农舍", "巴蜀府", 12.702, 99.908, 0, 0, "house-6", 0],
    ["南田屋顶", "碧武里府", 12.782, 99.917, 0, 1, "house-10", 0],
    ["莲塘农户", "巴蜀府", 12.659, 99.883, 0, 0, "house-6", 1],
    ["沙堤住户", "碧武里府", 12.752, 99.967, 1, 1, "house-6", -1],
    ["芒果园屋顶", "碧武里府", 13.006, 99.923, 2, 2, "house-10", -6],
    ["青竹小屋", "巴蜀府", 12.684, 99.918, 3, 0, "house-6", -12],
    ["风铃农舍", "碧武里府", 12.820, 99.924, 4, 1, "house-10", -18],
    ["朝露屋顶", "碧武里府", 12.907, 99.956, 5, 2, "house-6", -24],
    ["雨树住户", "巴蜀府", 12.618, 99.920, 5, 0, "house-10", -32],
  ];
  const knownIds = new Set(data.sites.map((site) => site.id));
  const jobs = tracks.map(([name, region, lat, lng, stage, team, kitId, visit], index) => {
    let suffix = 1301 + index;
    while (knownIds.has("PV-" + suffix)) suffix += tracks.length;
    const siteId = "PV-" + suffix;
    knownIds.add(siteId);
    const kit = demoKits.find((entry) => entry.id === kitId);
    const transferred = index === tracks.length - 1;
    data.sites.push({
      id: siteId, name, region, type: "农户屋顶", capacity: kit.capacity, lat, lng, owner: transferred ? "阿南" : "",
      access: "沿示例道路从南侧入户。", state: transferred ? "在管" : "待移交", date: stage >= 2 ? d(visit + 1) : "",
      contact: "演示住户 " + (index + 1), phone: "", address: region + "（演示定位）", equipment: [],
      ...(transferred ? { service: makeService(d(-8), "施工移交") } : {}),
    });
    const entries = Array.from({ length: stage + 1 }, (_, position) => ({
      stage: position, date: d(Math.min(0, visit + position)), author: buildTeams[team],
      notes: position === stage ? "本户已更新当前阶段，可查看对应现场留档。" : "已确认本阶段进度。",
      photos: [], evidence: position ? [buildStages[position].evidence[0]] : [],
    }));
    return {
      siteId, stage, team: buildTeams[team], installDate: d(visit), kitId, survey: {
        meter: "DEMO-MTR-" + (index + 301), date: d(Math.min(-1, visit - 2)), notes: "现场确认屋面和入户位置。",
        docs: Object.fromEntries(surveyEvidence.map(([key]) => [key, true])),
      },
      entries, handoff: transferred ? { date: d(-8), owner: "阿南" } : null,
    };
  });
  const baseStock = [168, 12, 1, 20, 10];
  const moves = seedSkus.map((sku, index) => ({
    id: "MV-" + (index + 1), date: d(-40), type: "期初", operator: "林伟",
    lines: [{ sku: sku.id, qty: baseStock[index] }], notes: "虚构库存期初结存",
  }));
  moves.push({
    id: "MV-6", date: d(-3), type: "入库", operator: "林伟",
    lines: [{ sku: "PV-550", qty: 56 }, { sku: "INV-6", qty: 6 }], notes: "演示采购入库",
  });
  for (const job of jobs.filter((entry) => entry.stage > 0)) {
    const kit = demoKits.find((entry) => entry.id === job.kitId);
    for (const [sku, qty] of Object.entries(kit.amounts)) {
      const opening = moves.find((entry) => entry.type === "期初" && entry.lines[0].sku === sku);
      opening.lines[0].qty += qty;
    }
    moves.push({
      id: "MV-" + (moves.length + 1), date: job.installDate, type: "出库", operator: "林伟", team: job.team,
      siteIds: [job.siteId], lines: Object.entries(kit.amounts).map(([sku, qty]) => ({ sku, qty })), notes: "演示安装发料",
    });
  }
  data.construction = jobs;
  data.skus = structuredClone(seedSkus);
  data.stockMoves = moves.reverse();
  for (const [index, start] of [[0, dayShift(today, -400)], [1, dayShift(today, -505)], [2, dayShift(today, -600)], [7, dayShift(today, -2500)], [8, dayShift(today, -2600)]]) {
    const site = data.sites.find((entry) => entry.id === "PV-" + String(index + 1).padStart(4, "0"));
    if (site && !site.service) site.service = makeService(start, "演示补录");
  }
  data.lifecycleVersion = 1;
  return data;
}
