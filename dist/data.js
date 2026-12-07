"use strict";

const people = ["林伟", "阿南", "苏帕", "纳林"];
const teams = ["调度负责人", "现场技师", "现场技师", "现场技师"];
const siteTypes = ["农户屋顶", "住宅屋顶", "工商业屋顶", "地面电站"];
const ticketTypes = ["故障维修", "定期巡检", "组件清洗", "专项检查", "设备更换", "临时任务"];
const statusLabels = {
  new: "待派单", assigned: "待上门", working: "处理中", paused: "已暂缓",
  review: "待验收", done: "已完成", cancelled: "已取消",
};
const statusColors = {
  new: "orange", assigned: "blue", working: "blue", paused: "slate",
  review: "purple", done: "green", cancelled: "slate",
};
const thailand = "Asia/Bangkok";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: thailand, dateStyle: "short" }).format(new Date());
function dayShift(date, days) {
  const time = new Date(date + "T12:00:00Z");
  time.setUTCDate(time.getUTCDate() + Number(days));
  return time.toISOString().slice(0, 10);
}
function d(days) { return dayShift(today, days); }
const now = () => new Date().toISOString();
function visitDate() {
  return new Intl.DateTimeFormat(language, {
    timeZone: thailand, month: "long", day: "numeric", weekday: "long",
  }).format(new Date());
}
const defaultChecks = ["检查组件外观与积灰", "查看逆变器运行与告警", "检查线缆、接头和固定件", "核对接地与现场防护"];
const baseSites = [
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
const seedSites = baseSites.map(([name, region, type, capacity, lat, lng, owner, warranty, access], index) => ({
  id: "PV-" + String(index + 1).padStart(4, "0"), name, region, type, capacity, lat, lng, owner, access,
  state: index === 10 ? "暂停" : "在管", date: d(-400 - 7 * index), contact: "演示联系人 " + (index + 1), phone: "",
  address: region + "（演示定位）",
  equipment: [{ model: capacity > 25 ? "并网逆变器 30 kW" : "并网逆变器 8 kW", serial: "DEMO-INV-" + (1001 + index), warranty: d(warranty) }],
}));
for (let index = 12; index < 1248; index++) {
  const source = seedSites[index % baseSites.length];
  const number = index + 1;
  const lat = source.lat + Math.sin(number * 2.7) * ((number % 31) + 2) / 470;
  const lng = source.lng + Math.cos(number * 3.4) * ((number % 37) + 2) / 430;
  seedSites.push({
    ...source, id: "PV-" + String(number).padStart(4, "0"),
    name: source.region + " · 演示站 " + number, contact: "", access: "", equipment: [],
    lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)), state: number % 19 === 0 ? "暂停" : "在管",
  });
}
const [hua, cha, farm, river, warehouse, city, mai, pine, blue, north] = seedSites;
const initialTickets = [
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
const seedTickets = initialTickets.map(([site, title, type, priority, status, owner, when, description], index) => ({
  id: "WO-" + (1048 - index), siteId: site.id, title, type, priority, status, owner, due: d(when), description,
  created: d(Math.min(when, 0) - 2), source: type === "定期巡检" ? "巡检计划" : "人工登记",
  checks: type === "定期巡检" ? defaultChecks : [], review: status === "review" || priority === "紧急",
  log: [{ label: status === "done" ? "检修归档" : "工单已登记", at: d(Math.min(when, 0) - 1) }],
  notes: status === "done" || status === "review" ? description : "",
  completed: status === "done" ? d(when) : "",
}));
const seedPlans = [
  { id: "PL-01", siteId: cha.id, name: "七岩合作社季度巡检", cycle: 90, mode: "固定周期", date: d(0), owner: "阿南", template: "TP-01", active: true, linked: 1047 },
  { id: "PL-02", siteId: farm.id, name: "椰林农场组件清洗", cycle: 30, mode: "滚动周期", date: d(4), owner: "苏帕", template: "TP-02", active: true },
  { id: "PL-03", siteId: warehouse.id, name: "大城东仓库季度巡检", cycle: 90, mode: "固定周期", date: d(10), owner: "纳林", template: "TP-01", active: true },
  { id: "PL-04", siteId: pine.id, name: "松林小站专项巡检", cycle: 180, mode: "固定周期", date: d(29), owner: "阿南", template: "TP-01", active: true },
];
const seedTemplates = [
  { id: "TP-01", name: "光伏站点标准巡检", type: "定期巡检", items: defaultChecks },
  { id: "TP-02", name: "组件清洗", type: "组件清洗", items: ["确认作业条件与现场防护", "清洗组件表面", "检查清洗后组件及现场"] },
];
const seedParts = [
  { id: "PT-01", date: d(-3), siteId: farm.id, ticketId: "WO-1036", name: "线缆固定夹", amount: 4, unit: "个", actor: "苏帕", notes: "替换老化固定夹" },
  { id: "PT-02", date: d(-1), siteId: cha.id, ticketId: "WO-1038", name: "防水接头", amount: 2, unit: "个", actor: "阿南", notes: "屋顶配电柜维护" },
];
const seedData = () => {
  const tickets = structuredClone(seedTickets);
  tickets[1].planId = "PL-01";
  tickets[1].occurrence = today;
  return {
    sites: structuredClone(seedSites), tickets, plans: structuredClone(seedPlans),
    templates: structuredClone(seedTemplates), parts: structuredClone(seedParts), replacements: [],
  };
};
