import { thailand, validDate } from "@/data/seed";
import type { Language, Sku, StockMove } from "@/types/ops";
import { exportWorkbooks } from "./excel";

type Translate = (text: string, ...args: (string | number)[]) => string;

const receiptColumns: Record<Language, string[]> = {
  "zh-CN": ["物料编码", "进货日期", "进货数量", "备注"],
  en: ["Material code", "Receipt date", "Received quantity", "Notes"],
  th: ["รหัสวัสดุ", "วันที่รับเข้า", "จำนวนรับเข้า", "หมายเหตุ"],
};

export interface ReceiptImportRow {
  sku: string;
  date: string;
  qty: number;
  notes: string;
}

export function downloadReceiptTemplate(skus: Sku[], lang: Language, t: Translate) {
  return exportWorkbooks(t("进货导入模板"), [
    { name: t("填写进货"), rows: [receiptColumns[lang]] },
    {
      name: t("物料编码参考"),
      rows: [
        [t("物料编码"), t("物料型号"), t("单位")],
        ...skus.map(({ id, model, unit }) => [id, t(model), t(unit)]),
      ],
      filter: true,
    },
  ]);
}

export async function readReceiptFile(file: File, skus: Sku[], today: string, t: Translate) {
  if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > 2 * 1024 * 1024) {
    throw new Error(t("请选择 2 MB 以内的 .xlsx 文件。"));
  }
  const XLSX = await import("xlsx");
  const bytes = await file.arrayBuffer();
  let book;
  try {
    book = XLSX.read(bytes, { sheets: 0, sheetRows: 502 });
  } catch {
    throw new Error(t("无法读取 Excel 文件。"));
  }
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet?.["!ref"]) throw new Error(t("请使用进货导入模板。"));

  const header = receiptColumns["zh-CN"].map((_, c) => sheet[XLSX.utils.encode_cell({ r: 0, c })]?.v);
  if (!Object.values(receiptColumns).some((columns) => columns.every((name, c) => name === header[c]))) {
    throw new Error(t("请使用进货导入模板。"));
  }
  const range = XLSX.utils.decode_range(sheet["!fullref"] || sheet["!ref"]);
  if (range.e.r > 500) throw new Error(t("每次可导入 1 至 500 行进货明细。"));

  const skuIds = new Set(skus.map(({ id }) => id));
  const rows: ReceiptImportRow[] = [];
  for (let r = 1; r <= range.e.r; r++) {
    const cells = header.map((_, c) => sheet[XLSX.utils.encode_cell({ r, c })]);
    const [rawSku, rawDate, rawQty, rawNotes] = cells.map((cell) => cell?.v ?? "");
    const fail = (message: string): never => { throw new Error(t("第 {0} 行 · {1}", r + 1, t(message))); };
    if (cells.some((cell) => cell?.f || cell?.F || cell?.t === "e")) {
      fail("请将公式或错误单元格替换为实际值。");
    }
    if ([rawSku, rawDate, rawQty, rawNotes].every((value) => String(value).trim() === "")) continue;

    const sku = String(rawSku).trim().toUpperCase();
    if (!skuIds.has(sku)) fail("物料编码不存在，请核对编码参考。");
    const dateParts = typeof rawDate === "number" && Number.isFinite(rawDate)
      ? XLSX.SSF.parse_date_code(Math.floor(rawDate), { date1904: book.Workbook?.WBProps?.date1904 })
      : null;
    const date = dateParts
      ? [dateParts.y, dateParts.m, dateParts.d].map((n, i) => String(n).padStart(i ? 2 : 4, "0")).join("-")
      : String(rawDate).trim();
    const qtyText = String(rawQty).trim();
    const qty = Number(qtyText);
    const notes = String(rawNotes).trim();
    if (!validDate(date) || date > today) fail("进货日期须为有效日期且不能晚于今天。");
    if (!/^\d+$/.test(qtyText) || qty < 1 || qty > 1_000_000) fail("进货数量须为 1 至 1,000,000 的整数。");
    if (Array.from(notes).length > 400) fail("备注不能超过 400 个字符。");
    rows.push({ sku, date, qty, notes });
  }
  if (!rows.length) throw new Error(t("每次可导入 1 至 500 行进货明细。"));
  return rows;
}

export function exportStockLedger(
  date: string,
  skus: Sku[],
  balance: Map<string, number>,
  receipts: Map<string, { date: string; qty: number }>,
  t: Translate
) {
  const header = [
    "库存快照日期", "物料编码", "物料型号", "单位", "现存库存", "库存下限",
    "预警", "待补数量", "最近进货日期", "最近进货数量",
  ].map((label) => t(label));
  const rows = skus.map(({ id, model, unit, min }) => {
    const qty = balance.get(id) ?? 0;
    const latest = receipts.get(id);
    return [
      date, id, t(model), t(unit), qty, min, t(qty < min ? "需补货" : "充足"),
      Math.max(0, min - qty), latest?.date, latest?.qty,
    ];
  });
  return exportWorkbooks(`${t("库存台账")}-${date}`, [
    { name: t("库存台账"), rows: [header, ...rows], filter: true },
    { name: t("低库存预警型号"), rows: [header, ...rows.filter((row) => Number(row[7]) > 0)], filter: true },
  ]);
}

export function exportStockHistory(
  period: string,
  moves: StockMove[],
  skus: Sku[],
  resolvePersonName: (value: string) => string,
  t: Translate
) {
  const catalog = new Map(skus.map((sku) => [sku.id, sku]));
  const totals = new Map<string, Record<StockMove["type"], number>>();
  for (const move of moves) {
    for (const { sku, qty } of move.lines) {
      const amounts = totals.get(sku) ?? { 期初: 0, 入库: 0, 出库: 0 };
      amounts[move.type] += qty;
      totals.set(sku, amounts);
    }
  }
  const bangkok = new Intl.DateTimeFormat("sv-SE", {
    timeZone: thailand,
    dateStyle: "short",
    timeStyle: "medium",
  });
  function formatTime(value?: string) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : bangkok.format(date);
  }
  return exportWorkbooks(`${t("库存流水")}-${period}`, [
    {
      name: t("出入库单据"),
      rows: [
        [
          "流水编号", "业务日期", "登记时间（泰国）", "流水类型", "计划安装日",
          "安装大队", "站点编号", "经手人", "备注",
        ].map((label) => t(label)),
        ...moves.map((move) => [
          move.id, move.date, formatTime(move.createdAt),
          t(move.type), move.installDate, t(move.team || ""), move.siteIds?.join(", "),
          t(resolvePersonName(move.operator)), t(move.notes),
        ]),
      ],
      filter: true,
    },
    {
      name: t("物料流水明细"),
      rows: [
        [
          "流水编号", "业务日期", "流水类型", "物料编码", "物料型号", "单位", "数量", "库存变动",
        ].map((label) => t(label)),
        ...moves.flatMap((move) => move.lines.map(({ sku, qty }) => {
          const item = catalog.get(sku);
          return [move.id, move.date, t(move.type), sku, t(item?.model || ""), t(item?.unit || ""),
            qty, move.type === "出库" ? -qty : qty];
        })),
      ],
      filter: true,
    },
    {
      name: t("按物料汇总"),
      rows: [
        ["物料编码", "物料型号", "单位", "期初入账", "入库", "出库", "库存变动"].map((label) => t(label)),
        ...Array.from(totals, ([sku, amounts]) => {
          const item = catalog.get(sku);
          return [sku, t(item?.model || ""), t(item?.unit || ""),
            amounts.期初, amounts.入库, amounts.出库, amounts.期初 + amounts.入库 - amounts.出库];
        }),
      ],
      filter: true,
    },
  ]);
}

export function exportStockPlan(
  date: string,
  team: string,
  lines: { sku: string; qty: number }[],
  jobs: { id: string; team: string; kit: string; status: string }[],
  skus: Sku[],
  balance: Map<string, number>,
  t: Translate
) {
  const catalog = new Map(skus.map((sku) => [sku.id, sku]));
  return exportWorkbooks(`${t("每日安装备货")}-${date}`, [
    {
      name: t("备货清单"),
      rows: [
        [
          "计划安装日", "安装大队", "物料编码", "物料型号", "单位",
          "待出库需求", "当前库存", "预计出库后", "缺货数量",
        ].map((label) => t(label)),
        ...lines.map(({ sku, qty }) => {
          const item = catalog.get(sku);
          const current = balance.get(sku) ?? 0;
          return [date, t(team || "全部安装大队"), sku, t(item?.model || ""), t(item?.unit || ""),
            qty, current, current - qty, Math.max(0, qty - current)];
        }),
      ],
      filter: true,
    },
    {
      name: t("当日安装住户"),
      rows: [
        ["计划安装日", "站点编号", "安装大队", "安装套件", "状态"].map((label) => t(label)),
        ...jobs.map((job) => [date, job.id, t(job.team), t(job.kit), t(job.status)]),
      ],
      filter: true,
    },
  ]);
}
