import { people, siteTypes, statusLabels } from "@/data/seed";
import type { OpsDatabase, Site, Ticket } from "@/types/ops";

export const siteColumns = [
  "站点编号",
  "站点名称",
  "区域",
  "类型",
  "装机容量",
  "纬度",
  "经度",
  "负责人",
  "服务状态",
  "地址",
  "联系人",
  "电话",
  "到达说明",
];

async function getXlsx() {
  return import("xlsx");
}

type WorkbookRows = (string | number | null | undefined)[][];

export async function exportWorkbooks(
  filename: string,
  sheets: { name: string; rows: WorkbookRows; filter?: boolean }[]
): Promise<void> {
  const XLSX = await getXlsx();
  const book = XLSX.utils.book_new();
  for (const { name, rows, filter } of sheets) {
    const page = XLSX.utils.aoa_to_sheet(rows);
    page["!cols"] = rows[0].map((header) => ({
      wch: Math.max(18, String(header || "").length * 2 + 4),
    }));
    if (filter && page["!ref"]) page["!autofilter"] = { ref: page["!ref"] };
    XLSX.utils.book_append_sheet(book, page, name);
  }
  XLSX.writeFile(book, filename + ".xlsx");
}

export function exportWorkbook(filename: string, sheet: string, values: WorkbookRows) {
  return exportWorkbooks(filename, [{ name: sheet, rows: values }]);
}

export function exportSitesWorkbook(sites: Site[]) {
  return exportWorkbook("光伏站点档案", "站点档案", [
    siteColumns,
    ...sites.map((site) => [
      site.id,
      site.name,
      site.region,
      site.type,
      site.capacity,
      site.lat,
      site.lng,
      site.owner,
      site.state,
      site.address,
      site.contact,
      site.phone,
      site.access,
    ]),
  ]);
}

export function downloadSiteTemplate(mode: "add" | "update") {
  if (mode === "update") {
    return exportWorkbook("站点批量更新模板", "站点档案", [
      ["站点编号", "负责人", "巡检周期"],
      ["PV-0002", "阿南", 90],
    ]);
  }
  return exportWorkbook("站点新增模板", "站点档案", [
    siteColumns,
    ["PV-9001", "示例站点", "巴蜀府", "农户屋顶", 12, 12.6, 99.9, "阿南", "在管", "", "", "", ""],
  ]);
}

export function exportReportWorkbook(
  reportMonth: string,
  tickets: Ticket[],
  getSite: (id: string) => Site | undefined
) {
  return exportWorkbook("光伏运维报告-" + reportMonth, "工单明细", [
    ["工单编号", "站点编号", "站点名称", "工单标题", "类型", "状态", "执行人", "计划日期", "完成日期", "现场记录"],
    ...tickets.map((ticket) => [
      ticket.id,
      ticket.siteId,
      getSite(ticket.siteId)?.name,
      ticket.title,
      ticket.type,
      statusLabels[ticket.status],
      ticket.owner,
      ticket.due,
      ticket.completed,
      ticket.notes,
    ]),
  ]);
}

export interface ImportedSiteAdd extends Omit<Site, "equipment" | "date"> {
  equipment: [];
  date: "";
}

export interface ImportedSiteUpdate {
  id: string;
  owner: string;
  cycle: number | null;
}

export async function parseSiteImportFile(
  file: File | null,
  mode: "add" | "update",
  db: OpsDatabase,
  t: (text: string, ...args: (string | number)[]) => string
): Promise<ImportedSiteAdd[] | ImportedSiteUpdate[]> {
  if (!file?.size || file.size > 10 * 1024 * 1024) {
    throw new Error(t("请选择 10 MB 以内的 Excel 文件。"));
  }
  const XLSX = await getXlsx();
  const book = XLSX.read(await file.arrayBuffer());
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]], {
    defval: "",
    raw: false,
  });
  if (!rows.length || rows.length > 10000) {
    throw new Error(t("Excel 需包含 1 至 10,000 行站点。"));
  }

  const ids = new Set<string>();
  const allowedPeople = people as readonly string[];
  const allowedTypes = siteTypes as readonly string[];

  return rows.map((row, index) => {
    const read = (key: string) => String(row[key] ?? "").trim();
    const problem = (message: string): never => {
      throw new Error(t("第 {0} 行 · {1}", index + 2, t(message)));
    };

    const id = read("站点编号").toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(id)) problem("请填写有效的站点编号。");
    if (ids.has(id)) problem("工作簿内站点编号重复。");
    ids.add(id);

    const existing = db.sites.find((item) => item.id === id);
    if (mode === "add" && existing) {
      problem("站点编号已存在。如需更新负责人，切换为批量更新。");
    }
    if (mode === "update" && !existing) {
      problem("更新的站点编号不存在。");
    }

    if (mode === "update") {
      const owner = read("负责人");
      const cycle = read("巡检周期");
      if (owner && !allowedPeople.includes(owner)) problem("负责人需从林伟、阿南、苏帕、纳林中选择。");
      if (cycle && (!/^\d+$/.test(cycle) || +cycle < 1 || +cycle > 730)) {
        problem("巡检周期需为 1 至 730 天。");
      }
      if (!owner && !cycle) problem("请填写负责人或巡检周期。");
      if (cycle && !db.plans.some((item) => item.siteId === id && item.active)) {
        problem("该站没有启用的巡检计划。");
      }
      return { id, owner, cycle: cycle ? Number(cycle) : null };
    }

    const name = read("站点名称");
    const region = read("区域");
    const type = read("类型") || siteTypes[0];
    const capacity = Number(read("装机容量"));
    const latValue = read("纬度");
    const lngValue = read("经度");
    const lat = latValue ? Number(latValue) : null;
    const lng = lngValue ? Number(lngValue) : null;
    const owner = read("负责人");
    const state = (read("服务状态") || "在管") as Site["state"];

    if (!name || !region || !allowedTypes.includes(type)) {
      problem("需填写站点名称、区域和有效的类型。");
    }
    if (!read("装机容量") || !Number.isFinite(capacity) || capacity < 0) {
      problem("请填写有效的装机容量。");
    }
    if (
      (lat === null) !== (lng === null) ||
      (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng!) > 180))
    ) {
      problem("经纬度应同时为空或填写有效坐标。");
    }
    if (owner && !allowedPeople.includes(owner)) problem("负责人需从林伟、阿南、苏帕、纳林中选择。");
    if (!["在管", "暂停", "终止服务"].includes(state)) problem("请填写有效的服务状态。");

    return {
      id,
      name,
      region,
      type,
      capacity,
      lat,
      lng,
      owner,
      state,
      address: read("地址"),
      contact: read("联系人"),
      phone: read("电话"),
      access: read("到达说明"),
      equipment: [],
      date: "",
    };
  }) as ImportedSiteAdd[] | ImportedSiteUpdate[];
}
