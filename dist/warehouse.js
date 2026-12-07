"use strict";

function stockBalance(data = db) {
  const quantities = new Map(data.skus.map((sku) => [sku.id, 0]));
  for (const movement of data.stockMoves) {
    const sign = movement.type === "出库" ? -1 : 1;
    for (const { sku, qty } of movement.lines) quantities.set(sku, (quantities.get(sku) || 0) + sign * qty);
  }
  return quantities;
}
function plannedJobs(data, date, team) {
  return data.construction.filter((job) => job.installDate === date && (!team || job.team === team));
}
function issuedSites(data) {
  return new Set(data.stockMoves.filter((move) => move.type === "出库").flatMap((move) => move.siteIds));
}
function issueLines(entries) {
  const slots = new Map();
  for (const job of entries) {
    for (const [sku, qty] of Object.entries(kitFor(job.kitId).amounts)) {
      slots.set(sku, (slots.get(sku) || 0) + qty);
    }
  }
  return Array.from(slots, ([sku, qty]) => ({ sku, qty }));
}
function stockShortfalls(data, lines) {
  const balance = stockBalance(data);
  return lines.filter(({ sku, qty }) => qty > (balance.get(sku) || 0));
}
function stockAlerts() {
  const balance = stockBalance();
  return db.skus.filter((sku) => balance.get(sku.id) < sku.min);
}
function orderTabs(tab, date, team) {
  return '<div class="tabs">' + [["plan", "每日安装备货"], ["stock", "库存台账"], ["history", "出入库记录"]].map(([key, label]) =>
    link(label, url("warehouse", { tab: key, date, ...(team ? { team } : {}) }), "tab" + (key === tab ? " is-on" : ""))
  ).join("") + "</div>";
}
function stockQuantity(quantity, unit) {
  return fmt(quantity) + " " + tr(unit);
}
function weekdayInstall(date, team) {
  const jobs = plannedJobs(db, date, team);
  const issued = issuedSites(db);
  const pending = jobs.filter((job) => !issued.has(job.siteId) && !job.handoff);
  const lines = issueLines(pending);
  const balance = stockBalance();
  const forecast = rows(["型号 / 物料", "待出库需求", "当前库存", "预计出库后"], lines.map(({ sku, qty }) => {
    const item = db.skus.find((entry) => entry.id === sku);
    const remaining = (balance.get(sku) || 0) - qty;
    return [
      '<strong class="cell-main">' + e(item.model) + '</strong><span class="sub">' + e(sku) + "</span>",
      e(stockQuantity(qty, item.unit)), e(stockQuantity(balance.get(sku) || 0, item.unit)),
      remaining < 0 ? pill("缺 " + stockQuantity(-remaining, item.unit), "red") :
        remaining < item.min ? pill(stockQuantity(remaining, item.unit) + " · 低于下限", "orange") : e(stockQuantity(remaining, item.unit)),
    ];
  }), "当日没有待发物料");
  const summary = '<div class="line-item"><strong>' + fmt(jobs.length) + ' 户计划安装</strong><span class="sub">' +
    fmt(jobs.filter((job) => issued.has(job.siteId)).length) + " 户已发料 · " + fmt(pending.length) + " 户待发料</span></div>";
  const filters = '<form class="filters" data-filters><input type="hidden" name="tab" value="plan">' +
    field("计划安装日", input("date", date, 'type="date" required')) +
    field("安装大队", filter("team", "选择安装大队", opt("全部安装大队", "", team) + options(buildTeams, team))) + "</form>";
  const short = stockShortfalls(db, lines);
  const quantityPanel = panel("型号需求与库存核对", forecast, "", true);
  const list = jobs.map((job) => {
    const site = getSite(job.siteId);
    return '<div class="line-item"><div>' + link(site.name, buildUrl(site.id)) + "<p>" + e(job.team || "未排队") + " · " +
      e(kitFor(job.kitId).name) + "</p></div>" + (issued.has(site.id) ? pill("已出库", "green") :
        job.handoff ? pill("已移交") : pill("待出库", "orange")) + "</div>";
  }).join("") || empty("当天没有安排安装的住户");
  return '<div class="stack"><section class="panel">' + filters + '</section>' +
    (short.length ? callout("有 " + short.length + " 个型号库存不足，补货后可确认本批出库。", "warn") : "") +
    '<div class="grid">' + quantityPanel +
    panel("当日安装住户", summary + list, pending.length ? btn("确认当日出库", "stock-issue", { id: date, value: team, type: "primary" }) : "") +
    "</div></div>";
}
function stockTable() {
  const balance = stockBalance(), alerts = stockAlerts();
  return (alerts.length ? callout(fmt(alerts.length) + " 个型号低于库存下限。登记入库后会重新核算。", "warn") : "") +
    panel("现存库存", rows(["型号 / 物料", "现存库存", "库存下限", "预警", "操作"], db.skus.map((sku) => {
      const quantity = balance.get(sku.id);
      return [
        '<strong class="cell-main">' + e(sku.model) + '</strong><span class="sub">' + e(sku.id) + "</span>",
        e(stockQuantity(quantity, sku.unit)), e(stockQuantity(sku.min, sku.unit)),
        quantity < sku.min ? pill("需补货", "red") : pill("充足", "green"),
        btn("编辑型号", "sku-form", { id: sku.id }) + " " + btn("入库", "stock-receive", { id: sku.id }),
      ];
    })), "", true);
}
function stockHistory() {
  return panel("库存流水", rows(["业务日期 / 登记时间", "流水 / 类型", "型号与数量", "安装去向", "经手人 / 备注"],
    db.stockMoves.map((move) => [
      e(move.date) + (move.createdAt ? '<span class="sub">' + e(new Intl.DateTimeFormat(language, { timeZone: thailand, timeStyle: "short" }).format(new Date(move.createdAt))) + " ICT</span>" : ""),
      e(move.id) + " " + pill(move.type, { 入库: "green", 出库: "blue" }[move.type]),
      move.lines.map(({ sku, qty }) => '<span class="cell-main">' + e(sku) + " · " + e(stockQuantity(qty, db.skus.find((item) => item.id === sku)?.unit || "")) + "</span>").join(""),
      move.siteIds?.length ? '<strong class="cell-main">' + move.siteIds.length + ' 户</strong>' +
        move.siteIds.map((id) => getSite(id) ? link(id, buildUrl(id), "cell-main") : e(id)).join("") : "—",
      e(move.operator) + '<span class="sub">' + e(move.notes) + "</span>",
    ])), "", true);
}
views.warehouse = function ({ tab = "plan", date = today, team = "" }) {
  const chosenDate = validDate(date) ? date : today;
  return title("仓库管理", "按型号记录库存与进货，按当天实际排期汇总各户的安装用料。",
    btn("登记进货", "stock-receive", { type: "primary", symbol: "package-plus" }) +
    (tab === "stock" ? btn("新增物料型号", "sku-form", { symbol: "plus" }) : "")) +
    orderTabs(tab, chosenDate, team) + (tab === "stock" ? stockTable() : tab === "history" ? stockHistory() : weekdayInstall(chosenDate, team));
};

function openSku(id) {
  const item = db.skus.find((entry) => entry.id === id);
  showDialog(item ? "编辑物料型号" : "新增物料型号", field("物料编码", input("id", item?.id, item ? "readonly" : 'required maxlength="24" pattern="[A-Za-z0-9\\-]+"')) +
    field("名称及型号", input("model", item?.model, 'required maxlength="60"')) +
    field("单位", input("unit", item?.unit, 'required maxlength="10"')) +
    field("最低库存", input("min", item?.min ?? 0, 'type="number" required min="0" step="1" max="1000000"')), (form) => {
    const key = valueOf(form, "id").toUpperCase();
    const model = valueOf(form, "model"), unit = valueOf(form, "unit");
    const min = Number(valueOf(form, "min"));
    if (!/^[A-Z0-9-]{1,24}$/.test(key) || !model || !unit || !Number.isSafeInteger(min) || min < 0) throw Error("请填写有效的编码、型号、单位和库存下限。");
    saveChange((next) => {
      const stored = next.skus.find((entry) => entry.id === key);
      if (stored && !item) throw Error("此物料编码已存在。");
      if (stored?.unit !== unit && stored && next.stockMoves.some((move) => move.lines.some((line) => line.sku === key))) {
        throw Error("该型号已有流水，计量单位须继续沿用。");
      }
      if (stored) Object.assign(stored, { model, unit, min });
      else next.skus.push({ id: key, model, unit, min });
    });
    finish("物料型号已保存", url("warehouse", { tab: "stock" }));
  });
}
function openReceipt(id) {
  const items = opt("选择物料", "", id) + db.skus.map((sku) => opt(sku.id + " · " + sku.model + "（" + sku.unit + "）", sku.id, id)).join("");
  showDialog("登记进货入库", field("物料型号", select("sku", items, "required")) +
    field("进货数量", input("qty", "", 'type="number" required min="1" max="1000000" step="1"')) +
    field("进货日期", input("date", today, 'type="date" required max="' + today + '"')) +
    field("经手人", select("operator", owners(tech), "required")) +
    field("批次或备注", area("notes", "", 'maxlength="400"'), true), (form) => {
    const sku = valueOf(form, "sku"), qty = Number(valueOf(form, "qty")), date = valueOf(form, "date");
    if (!Number.isSafeInteger(qty) || qty <= 0 || !validDate(date) || date > today) throw Error("请填写有效的进货日期和数量。");
    saveChange((next) => {
      if (!next.skus.some((item) => item.id === sku)) throw Error("该型号不可用。");
      next.stockMoves.unshift({
        id: nextId(next.stockMoves, "MV-"), type: "入库", date, createdAt: now(), notes: valueOf(form, "notes"),
        operator: valueOf(form, "operator"), lines: [{ sku, qty }],
      });
    });
    finish("进货已入库并更新结存", url("warehouse", { tab: "stock" }));
  }, undefined, "确认入库");
}
function openIssue(date, team) {
  const issued = issuedSites(db);
  const jobs = plannedJobs(db, date, team).filter((job) => !issued.has(job.siteId) && !job.handoff);
  if (!jobs.length) { toast("该日没有待发料住户。"); return; }
  const pendingLines = issueLines(jobs);
  const shortages = stockShortfalls(db, pendingLines);
  if (shortages.length) {
    const codes = shortages.map(({ sku }) => sku).join("、");
    showDialog("库存不足", callout("以下型号缺货：" + e(codes) + "。本批出库未保存，补货后可重试。", "warn"));
    return;
  }
  const body = '<p class="notice-muted field full">计划安装日期 ' + e(date) + " · " + e(team || "全部安装大队") +
    " · 共 " + jobs.length + " 户。保存后更新库存，并记录各户和实际出库日期。</p>" +
    '<p class="notice-muted field full">' + e(pendingLines.map(({ sku, qty }) => sku + " × " + qty).join(" · ")) + "</p>" +
    field("实际出库日期", input("outDate", today, 'type="date" required max="' + today + '"')) +
    field("经手人", select("operator", owners(tech), "required")) +
    field("备注", area("notes", "", 'maxlength="400"'), true);
  showDialog("确认安装物料出库", body, (form) => {
    const outDate = valueOf(form, "outDate");
    if (!validDate(outDate) || outDate > today) throw Error("请填写有效的实际出库日期。");
    saveChange((next) => {
      const existing = issuedSites(next);
      const batch = plannedJobs(next, date, team).filter((job) => !existing.has(job.siteId) && !job.handoff);
      if (batch.length !== jobs.length || batch.some((job) => !jobs.some((old) => old.siteId === job.siteId && old.kitId === job.kitId))) {
        throw Error("安装计划或发料状态已变化，请重新核对后提交。");
      }
      const lines = issueLines(batch);
      if (stockShortfalls(next, lines).length) throw Error("库存已变化，本批物料无法全部出库。");
      next.stockMoves.unshift({
        id: nextId(next.stockMoves, "MV-"), date: outDate, installDate: date, createdAt: now(), type: "出库", team,
        operator: valueOf(form, "operator"), notes: valueOf(form, "notes"), lines, siteIds: batch.map((job) => job.siteId),
      });
    });
    finish("已完成 " + jobs.length + " 户安装物料出库");
  }, undefined, "确认出库");
}
Object.assign(actions, { "sku-form": openSku, "stock-receive": openReceipt, "stock-issue": openIssue });
