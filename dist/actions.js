"use strict";

const valueOf = (form, name) => String(form.get(name) ?? "").trim();
function sitePicker(selected = "") {
  const choices = db.sites.map((site) => '<option value="' + e(site.id) + '">' + e(site.name) + "</option>").join("");
  return input("siteId", selected, 'required list="site-picker" placeholder="输入站点编号或从建议中选择"') +
    '<datalist id="site-picker">' + choices + "</datalist>";
}
function recordSite(form) {
  const site = getSite(valueOf(form, "siteId"));
  if (!site) throw Error("请选择有效的站点编号，可从输入建议中选择。");
  return site;
}
function finish(message, href) {
  if (dialog.open) dialog.close();
  if (href && href !== location.hash) location.hash = href;
  else render(false);
  toast(message);
}
function setTicketStatus(next, ticket, target, reason = "") {
  const statusWas = ticket.status;
  if (target === "paused") ticket.resumeStatus = statusWas;
  ticket.status = target;
  if (target === "done") {
    ticket.completed = today;
    const plan = next.plans.find((entry) => entry.id === ticket.planId);
    if (plan && plan.date === ticket.occurrence) {
      plan.date = dayShift(plan.mode === "固定周期" ? ticket.occurrence : today, plan.cycle);
    }
  } else if (statusWas === "done") ticket.completed = "";
  log(ticket, statusLabels[statusWas] + " → " + statusLabels[target] + (reason ? " · " + reason : ""));
}
function addTicket(next, details) {
  const ticket = {
    id: nextId(next.tickets, "WO-", 1048), checks: [], created: today, log: [], ...details,
  };
  log(ticket, "建立工单 · " + ticket.source);
  next.tickets.unshift(ticket);
  return ticket;
}
function generatePlans(manual = true) {
  const candidates = db.plans.filter((plan) => plan.active && plan.date <= d(14) &&
    getSite(plan.siteId)?.state === "在管" && !db.tickets.some((ticket) => ticket.planId === plan.id && ticket.occurrence === plan.date));
  if (!candidates.length) {
    if (manual) toast("本轮暂无新工单。同一计划与应做日期只生成一次。");
    return;
  }
  saveChange((next) => {
    for (const plan of candidates) {
      const template = next.templates.find((item) => item.id === plan.template);
      addTicket(next, {
        siteId: plan.siteId, title: plan.name, type: template?.type || "定期巡检",
        priority: "普通", status: plan.owner ? "assigned" : "new", owner: plan.owner, due: plan.date, source: "巡检计划",
        checks: template?.items || defaultChecks, description: "由" + plan.mode + "计划生成，请按清单记录现场结果。",
        planId: plan.id, occurrence: plan.date,
      });
    }
  });
  if (manual) finish("已生成 " + candidates.length + " 张巡检工单");
}
function openSiteForm(id) {
  const site = getSite(id);
  const body = field("站点名称", input("name", site?.name, 'required maxlength="90"')) +
    field("区域 / 府", input("region", site?.region, 'required maxlength="40"')) +
    field("站点类型", select("type", options(siteTypes, site?.type))) +
    field("装机容量（kWp）", input("capacity", site?.capacity, 'required type="number" min="0" step="any"')) +
    field("运维负责人", select("owner", owners(site?.owner, "未分配"))) +
    field("服务状态", select("state", options(site?.state === "待移交" ? ["待移交"] : ["在管", "暂停", "终止服务"], site?.state))) +
    field("安装日期", input("date", site?.date, 'type="date"')) +
    field("联系人", input("contact", site?.contact, 'maxlength="45"')) +
    field("电话", input("phone", site?.phone, 'type="tel" maxlength="30"')) +
    field("地址", input("address", site?.address, 'maxlength="180"')) +
    field("经度", input("lng", site?.lng, 'type="number" min="-180" max="180" step="any"')) +
    field("纬度", input("lat", site?.lat, 'type="number" min="-90" max="90" step="any"')) +
    '<div class="field full"><div class="actions">' + btn("采集当前位置", "site-location", { symbol: "locate-fixed" }) +
    '</div></div>' + field("到达说明", area("access", site?.access, 'maxlength="500"'), true);
  showDialog(site ? "编辑站点档案" : "新增站点", body, (form) => {
    const lat = valueOf(form, "lat"), lng = valueOf(form, "lng");
    if (Boolean(lat) !== Boolean(lng)) throw Error("经纬度需要同时填写。");
    const name = valueOf(form, "name"), region = valueOf(form, "region");
    if (!name || !region) throw Error("请填写站点名称和区域。");
    const created = saveChange((next) => {
      const record = site ? next.sites.find((item) => item.id === id) : { id: nextId(next.sites, "PV-", 0, 4), equipment: [] };
      Object.assign(record, Object.fromEntries(form), {
        name, region, capacity: Number(valueOf(form, "capacity")), lat: lat ? Number(lat) : null, lng: lng ? Number(lng) : null,
      });
      if (!site) next.sites.unshift(record);
      return record;
    });
    finish("站点档案已保存", url("site", { id: created.id }));
  });
}
function openTicketForm(siteId, parentId = "") {
  const original = getTicket(parentId);
  const body = field("关联站点", sitePicker(siteId), true) +
    '<div class="ticket-site-check field full" aria-live="polite" hidden></div>' +
    field("任务类型", select("type", options(ticketTypes, "故障维修"))) +
    field("工单标题", input("title", original ? original.title + " · 异常维修" : "", 'required maxlength="100"'), true) +
    field("优先级", select("priority", options(["普通", "高", "紧急"], original ? "高" : "普通"))) +
    field("计划日期", input("due", today, 'type="date" required')) +
    field("执行人", select("owner", owners("", "先登记，稍后派工"))) +
    field("登记来源", select("source", options(original ? ["巡检转维修"] : ["电话报修", "聊天转录", "人工登记"], original ? "巡检转维修" : "电话报修"))) +
    field("报修 / 作业描述", area("description", original ? original.notes : "", 'required maxlength="1200"'), true) +
    '<label class="check field full" style="display:flex"><input type="checkbox" name="review">完工后需负责人验收</label>';
  showDialog(original ? "登记关联维修工单" : "新建工单", body, (form) => {
    const site = recordSite(form);
    if (site.state !== "在管") throw Error("该站点已暂停或终止服务。恢复在管后可新建工单。");
    const owner = valueOf(form, "owner");
    const type = valueOf(form, "type");
    const priority = valueOf(form, "priority");
    const title = valueOf(form, "title"), description = valueOf(form, "description");
    if (!title || !description) throw Error("工单标题和作业描述不能为空。");
    const ticket = saveChange((next) => {
      const entry = addTicket(next, {
        siteId: site.id, parent: parentId, title, description, owner, type, priority, due: valueOf(form, "due"),
        source: valueOf(form, "source"), review: form.has("review") || priority === "紧急", status: owner ? "assigned" : "new",
        checks: type === "定期巡检" ? defaultChecks : [],
      });
      if (original) log(next.tickets.find((item) => item.id === parentId), "已建立关联维修工单 " + entry.id);
      return entry;
    });
    finish("工单已登记", url("ticket", { id: ticket.id }));
  }, (target) => {
    const form = target.querySelector("#editor");
    const siteInput = form.elements.siteId;
    const summary = form.querySelector(".ticket-site-check");
    const showSite = () => {
      const site = getSite(siteInput.value.trim());
      summary.hidden = !site;
      if (!site) return;
      const related = db.tickets.filter((ticket) => ticket.siteId === site.id && isOpen(ticket));
      summary.innerHTML = '<div class="ticket-site-selected">' + icon("map-pin") + '<strong>' + e(site.name) +
        '</strong>' + pill(site.state, site.state === "在管" ? "green" : "orange") + '</div>' +
        (related.length ? '<p>该站点有 ' + fmt(related.length) + ' 张未结工单</p><div class="ticket-existing">' +
          related.slice(0, 3).map((ticket) => ticketLink(ticket, "text-btn")).join("") +
          (related.length > 3 ? link("全部关联工单", url("tickets", { site: site.id }), "text-btn", "arrow-up-right") : "") +
          '</div>' : "");
      drawIcons();
    };
    siteInput.addEventListener("input", showSite);
    showSite();
  }, "创建工单");
}
function openAssign(ids) {
  const items = ids.map(getTicket).filter(Boolean);
  if (!items.length) { toast("请先勾选待派单或待上门工单。"); return; }
  const single = items.length === 1 ? items[0] : null;
  showDialog(single ? "安排派工 / 改期" : "批量派工 · " + items.length + " 项", field("执行人", select("owner", owners(single?.owner), "required")) +
    field("计划日期", input("due", single?.due || today, 'required type="date"')) +
    field("安排说明", area("notes", "", 'maxlength="500"'), true), (form) => {
    saveChange((next) => {
      for (const item of items) {
        const ticket = next.tickets.find((record) => record.id === item.id);
        if (!["new", "assigned", "working", "paused"].includes(ticket.status)) continue;
        const { owner, due } = Object.fromEntries(form);
        const note = valueOf(form, "notes");
        log(ticket, (ticket.owner && ticket.owner !== owner ? "转派 " + ticket.owner + " → " : "安排 ") + owner + " · " + due +
          (ticket.due && ticket.due !== due ? "（原计划 " + ticket.due + "）" : "") + (note ? " · " + note : ""));
        ticket.owner = owner;
        ticket.due = due;
        if (ticket.status === "new") ticket.status = "assigned";
      }
    });
    ids.forEach((id) => bulkSelection.delete(id));
    finish("派工安排已保存");
  }, undefined, "确认派工");
}
function draftKey(id) {
  return accountName ? "rixun-draft-" + accountName + ":" + id : "rixun-draft-" + id;
}
function getDraft(id) {
  if (draftMemory[id]) return draftMemory[id];
  try { return JSON.parse(localStorage.getItem(draftKey(id))); }
  catch { return null; }
}
function writeDraft(id, draft) {
  localStorage.setItem(draftKey(id), JSON.stringify(draft));
  draftMemory[id] = draft;
}
function clearDraft(id) {
  delete draftMemory[id];
  try { localStorage.removeItem(draftKey(id)); } catch {}
}
async function jpeg(file) {
  if (!file.type.startsWith("image/") || file.size > 15 * 1024 * 1024) throw Error("请选择 15 MB 以内的图片。");
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const ratio = Math.min(1, 880 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.74);
  } catch { throw Error("有照片无法读取，请改用 JPG 或 PNG。"); }
  finally { URL.revokeObjectURL(objectUrl); }
}
async function collectWork(form, previous, ticket) {
  const files = [...form.querySelector('[name="photos"]').files];
  const photos = files.length ? await Promise.all(files.map(jpeg)) : previous || [];
  if (photos.length > 3) throw Error("每份记录最多保存 3 张照片。");
  const data = new FormData(form);
  return {
    notes: valueOf(data, "notes"), photos, alert: data.has("alert"),
    results: ticket.checks.map((_, index) => valueOf(data, "check-" + index)),
  };
}
function openWork(id) {
  const ticket = getTicket(id);
  if (!ticket || ticket.status !== "working" || ticket.offline) { toast("请先开始处理，或等待离线记录恢复提交。"); return; }
  const draft = getDraft(id);
  const existing = draft?.photos || ticket.photos || [];
  const checks = ticket.checks.map((check, index) => field(check, select("check-" + index,
    opt("选择检查结果", "", "") + options(["正常", "异常", "不适用"], (draft?.results || ticket.results || [])[index]), "required"), true)).join("");
  showDialog("填写现场记录", checks + field("发现的问题与处理结果", area("notes", draft?.notes ?? ticket.notes, 'required maxlength="1600"'), true) +
    field("拍照或选择图片（最多 3 张）", '<input name="photos" type="file" accept="image/*" multiple>' +
      (existing.length ? '<span class="notice-muted">保留已有 ' + existing.length + ' 张，重新选图会替换。</span>' : ''), true) +
    (checks ? '<label class="check field full" style="display:flex"><input type="checkbox" name="alert"' + (draft?.alert ? ' checked' : '') +
      '>发现异常，提交后开关联维修单</label>' : "") +
    '<div class="field full"><div class="actions">' + btn("保存本机草稿", "draft", { id }) + '</div></div>', async (_, form) => {
    const payload = await collectWork(form, existing, ticket);
    if (!payload.notes) throw Error("请填写发现的问题与处理结果。");
    const openFollowup = payload.alert && navigator.onLine;
    saveChange((next) => {
      const entry = next.tickets.find((item) => item.id === id);
      const { alert, ...record } = payload;
      Object.assign(entry, record);
      if (navigator.onLine) setTicketStatus(next, entry, entry.review ? "review" : "done", "已提交现场记录");
      else { entry.offline = { alert }; log(entry, "离线现场记录已存本机"); }
    });
    clearDraft(id);
    if (openFollowup) { openTicketForm(ticket.siteId, id); render(false); }
    else finish(navigator.onLine ? "现场记录已提交" : "离线记录已保存，联网后恢复");
  }, (target) => {
    const draftButton = target.querySelector('[data-action="draft"]');
    draftButton._previousPhotos = existing;
  }, "提交记录");
}
function resumeOfflineRecords() {
  if (!navigator.onLine) return;
  const queued = db.tickets.filter((ticket) => ticket.offline && ticket.status === "working");
  if (!queued.length) { render(false); return; }
  try {
    saveChange((next) => {
      for (const ticket of next.tickets.filter((item) => item.offline && item.status === "working")) {
        if (ticket.offline.alert) ticket.followupNeeded = true;
        delete ticket.offline;
        setTicketStatus(next, ticket, ticket.review ? "review" : "done", "网络恢复，已恢复演示提交");
      }
    });
    render(false);
    toast("已恢复 " + queued.length + " 张工单的离线记录。");
  } catch (error) { toast(error.message); }
}

function openPlan(id) {
  const plan = getPlan(id);
  const templates = db.templates.map((template) => opt(template.name, template.id, plan?.template)).join("");
  showDialog(plan ? "编辑巡检计划" : "新建巡检计划", field("计划名称", input("name", plan?.name, 'required maxlength="100"'), true) +
    field("关联站点", sitePicker(plan?.siteId)) +
    field("标准模板", select("template", templates, "required")) +
    field("周期方式", select("mode", options(["固定周期", "滚动周期"], plan?.mode))) +
    field("间隔天数", input("cycle", plan?.cycle || 90, 'type="number" required min="1" max="730" step="1"')) +
    field("下次应做日期", input("date", plan?.date || d(7), 'type="date" required')) +
    field("默认执行人", select("owner", owners(plan?.owner, "生成待派工单"))) +
    '<label class="check field full" style="display:flex"><input type="checkbox" name="active"' +
    (plan?.active === false ? "" : " checked") + '>启用计划</label>', (form) => {
    const site = recordSite(form);
    const name = valueOf(form, "name");
    if (!name) throw Error("请输入计划名称。");
    if (plan && (valueOf(form, "date") !== plan.date || site.id !== plan.siteId) &&
      db.tickets.some((ticket) => ticket.planId === plan.id && ticket.occurrence === plan.date && isOpen(ticket))) {
      throw Error("本期已生成未结工单。请先结案，再修改站点或下次应做日期。");
    }
    saveChange((next) => {
      const record = plan ? next.plans.find((item) => item.id === id) : { id: nextId(next.plans, "PL-") };
      Object.assign(record, Object.fromEntries(form), { name, siteId: site.id, cycle: Number(valueOf(form, "cycle")), active: form.has("active") });
      if (!plan) next.plans.unshift(record);
    });
    finish("巡检计划已保存");
  });
}
function openTemplate(id) {
  const template = db.templates.find((item) => item.id === id);
  showDialog(template ? "编辑巡检模板" : "新建巡检模板", field("模板名称", input("name", template?.name, 'required maxlength="80"')) +
    field("任务类型", select("type", options(["定期巡检", "组件清洗", "专项检查"], template?.type))) +
    field("检查项（每行一项）", area("items", template?.items.join("\n"), 'required maxlength="1800"'), true), (form) => {
    const name = valueOf(form, "name"), items = valueOf(form, "items").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (!name || !items.length || items.length > 20) throw Error("请填写名称和 1 至 20 项检查内容。");
    saveChange((next) => {
      const record = template ? next.templates.find((item) => item.id === id) : { id: nextId(next.templates, "TP-") };
      Object.assign(record, { name, type: valueOf(form, "type"), items });
      if (!template) next.templates.unshift(record);
    });
    finish("巡检模板已保存");
  });
}
function equipmentEditor(id, position, replacement = false) {
  const site = getSite(id);
  if (!site) return;
  const index = position === "" ? -1 : Number(position);
  const device = site.equipment[index];
  const fill = replacement ? null : device;
  const extra = replacement ?
    field("关联工单（可留空）", select("ticketId", opt("不关联", "") +
      db.tickets.filter((item) => item.siteId === id).map((item) => opt(item.id + " · " + item.title, item.id)).join(""))) +
    field("更换日期", input("date", today, 'required type="date"')) +
    field("更换原因", area("notes", "", 'required maxlength="600"'), true) : "";
  showDialog(replacement ? "登记设备更换" : device ? "编辑设备档案" : "登记设备",
    field("设备型号", input("model", fill?.model, 'required maxlength="80"')) +
    field("设备序列号", input("serial", fill?.serial, 'required maxlength="80"')) +
    field("质保到期", input("warranty", fill?.warranty, 'type="date"')) + extra, (form) => {
    const model = valueOf(form, "model"), serial = valueOf(form, "serial");
    if (!model || !serial) throw Error("请输入设备型号和序列号。");
    if (replacement && serial === device?.serial) throw Error("新设备序列号需要与原设备不同。");
    if (db.sites.some((item) => item.equipment.some((record, offset) =>
      record.serial.toLowerCase() === serial.toLowerCase() && (item.id !== id || offset !== index)))) {
      throw Error("设备序列号已登记。");
    }
    saveChange((next) => {
      const target = next.sites.find((item) => item.id === id);
      const record = { model, serial, warranty: valueOf(form, "warranty") };
      if (replacement) next.replacements.unshift({
        ...record, id: nextId(next.replacements, "RP-"), siteId: id, oldSerial: device.serial,
        notes: valueOf(form, "notes"), date: valueOf(form, "date"), ticketId: valueOf(form, "ticketId"),
      });
      if (device) target.equipment[index] = record; else target.equipment.push(record);
    });
    finish(replacement ? "设备更换已归档" : "设备档案已保存");
  });
}
function openPart() {
  const orderOptions = (siteId) => opt("不关联", "") + db.tickets.filter((item) => item.siteId === siteId)
    .map((item) => opt(item.id + " · " + item.title, item.id)).join("");
  showDialog("登记备件消耗", field("站点", sitePicker()) +
    field("关联工单", select("ticketId", orderOptions(""))) +
    field("备件名称", input("name", "", 'required maxlength="80"')) +
    field("消耗数量", input("amount", "1", 'required type="number" min="0.01" step="0.01"')) +
    field("单位", input("unit", "个", 'required maxlength="12"')) +
    field("消耗日期", input("date", today, 'required type="date"')) +
    field("经手人", select("actor", owners(tech), "required")) +
    field("说明", area("notes", "", 'maxlength="500"'), true), (form) => {
    const site = recordSite(form);
    const name = valueOf(form, "name"), unit = valueOf(form, "unit"), ticketId = valueOf(form, "ticketId");
    if (!name || !unit) throw Error("请填写备件名称和单位。");
    if (ticketId && getTicket(ticketId)?.siteId !== site.id) throw Error("关联工单必须属于该站点。");
    saveChange((next) => next.parts.unshift({
      ...Object.fromEntries(form), id: nextId(next.parts, "PT-"), siteId: site.id, name, unit,
      amount: Number(valueOf(form, "amount")),
    }));
    finish("备件消耗已保存");
  }, (element) => {
    const picker = element.querySelector('[name="siteId"]');
    picker.addEventListener("input", () => { element.querySelector('[name="ticketId"]').innerHTML = orderOptions(picker.value.trim()); });
  });
}

let spreadsheetLoading;
function spreadsheet() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!spreadsheetLoading) spreadsheetLoading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "vendor/xlsx.js";
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => { spreadsheetLoading = undefined; script.remove(); reject(Error("Excel 组件加载失败。")); };
    document.head.append(script);
  });
  return spreadsheetLoading;
}
async function workbook(filename, sheet, values) {
  const xlsx = await spreadsheet();
  const book = xlsx.utils.book_new();
  const page = xlsx.utils.aoa_to_sheet(values);
  page["!cols"] = values[0].map((header) => ({ wch: Math.max(18, header.length * 2 + 4) }));
  xlsx.utils.book_append_sheet(book, page, sheet);
  xlsx.writeFile(book, filename + ".xlsx");
}
const siteColumns = ["站点编号", "站点名称", "区域", "类型", "装机容量", "纬度", "经度", "负责人", "服务状态", "地址", "联系人", "电话", "到达说明"];
function exportSites() {
  return workbook("光伏站点档案", "站点档案", [siteColumns, ...db.sites.map((site) => [
    site.id, site.name, site.region, site.type, site.capacity, site.lat, site.lng, site.owner, site.state, site.address,
    site.contact, site.phone, site.access,
  ])]);
}
async function importRows(file, mode) {
  if (!file?.size || file.size > 10 * 1024 * 1024) throw Error("请选择 10 MB 以内的 Excel 文件。");
  const xlsx = await spreadsheet();
  const book = xlsx.read(await file.arrayBuffer());
  const rows = xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: "", raw: false });
  if (!rows.length || rows.length > 10000) throw Error("Excel 需包含 1 至 10,000 行站点。");
  const ids = new Set();
  return rows.map((row, index) => {
    const read = (key) => String(row[key] ?? "").trim();
    const problem = (message) => { throw Error("第 " + (index + 2) + " 行 · " + message); };
    const id = read("站点编号").toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{1,29}$/.test(id)) problem("请填写有效的站点编号。");
    if (ids.has(id)) problem("工作簿内站点编号重复。");
    ids.add(id);
    const existing = getSite(id);
    if (mode === "add" && existing) problem("站点编号已存在。如需更新负责人，切换为批量更新。");
    if (mode === "update" && !existing) problem("更新的站点编号不存在。");
    if (mode === "update") {
      const owner = read("负责人");
      const cycle = read("巡检周期");
      if (owner && !people.includes(owner)) problem("负责人需从林伟、阿南、苏帕、纳林中选择。");
      if (cycle && (!/^\d+$/.test(cycle) || +cycle < 1 || +cycle > 730)) problem("巡检周期需为 1 至 730 天。");
      if (!owner && !cycle) problem("请填写负责人或巡检周期。");
      if (cycle && !db.plans.some((item) => item.siteId === id && item.active)) problem("该站没有启用的巡检计划。");
      return { id, owner, cycle: cycle ? Number(cycle) : null };
    }
    const name = read("站点名称"), region = read("区域"), type = read("类型") || siteTypes[0];
    const capacity = Number(read("装机容量"));
    const latValue = read("纬度"), lngValue = read("经度");
    const lat = latValue ? Number(latValue) : null, lng = lngValue ? Number(lngValue) : null;
    const owner = read("负责人"), state = read("服务状态") || "在管";
    if (!name || !region || !siteTypes.includes(type)) problem("需填写站点名称、区域和有效的类型。");
    if (!read("装机容量") || !Number.isFinite(capacity) || capacity < 0) problem("请填写有效的装机容量。");
    if ((lat === null) !== (lng === null) || (lat !== null &&
      (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180))) problem("经纬度应同时为空或填写有效坐标。");
    if (owner && !people.includes(owner)) problem("负责人需从林伟、阿南、苏帕、纳林中选择。");
    if (!["在管", "暂停", "终止服务"].includes(state)) problem("请填写有效的服务状态。");
    return {
      id, name, region, type, capacity, lat, lng, owner, state, address: read("地址"), contact: read("联系人"), phone: read("电话"),
      access: read("到达说明"), equipment: [], date: "",
    };
  });
}
function openImport() {
  showDialog("Excel 导入 / 批量更新", '<p class="notice-muted field full">使用模板填写。入库前校验整张表，有一行错误就保留全部原记录。批量更新按编号匹配，可更新站点负责人及其启用计划的周期天数。</p>' +
    '<div class="actions field full" style="display:flex">' + btn("下载新增模板", "template-xlsx", { symbol: "download", value: "add" }) +
    btn("下载更新模板", "template-xlsx", { symbol: "download", value: "update" }) + "</div>" +
    field("导入方式", select("mode", opt("新增站点", "add") + opt("按编号批量更新", "update"))) +
    field("选择工作簿", '<input name="file" type="file" accept=".xlsx,.xls" required>'), async (form) => {
    const mode = valueOf(form, "mode");
    const entries = await importRows(form.get("file"), mode);
    saveChange((next) => {
      if (mode === "add") next.sites.unshift(...entries);
      else {
        const sites = new Map(next.sites.map((item) => [item.id, item]));
        for (const entry of entries) {
          if (entry.owner) sites.get(entry.id).owner = entry.owner;
          if (entry.cycle) next.plans.filter((plan) => plan.siteId === entry.id && plan.active).forEach((plan) => { plan.cycle = entry.cycle; });
        }
      }
    });
    finish("已处理 " + entries.length + " 条站点档案");
  });
}
function locate(callback) {
  if (!navigator.geolocation) { toast("当前浏览器不支持定位。"); return; }
  navigator.geolocation.getCurrentPosition(({ coords }) => callback(coords.latitude, coords.longitude),
    () => toast("无法获取当前位置。可以手动输入坐标或从站点发起附近查询。"), { timeout: 11000, maximumAge: 60000 });
}
const actions = {
  close() { dialog.close(); },
  page(_, value) { setQuery({ p: value }); },
  menu() {
    const entries = allNav.filter(([id]) => id !== "field" && (!phonePage || phoneRoutes.has(id)));
    const links = entries.map(([id, symbol, label]) => link(label, url(id), "btn", symbol)).join("");
    const searchAction = btn("搜索站点或工单", "global-search", { symbol: "search" });
    const settings = phonePage ? languagePicker() + btn("运维提醒", "alerts", { symbol: "bell" }) : "";
    showDialog("全部功能", '<div class="menu-actions">' + searchAction + links + '</div><div class="menu-settings actions">' +
      settings + btn("演示数据", "demo-info", { symbol: "database" }) + signOut() + "</div>");
  },
  "global-search"() { openGlobalSearch(); },
  account() {
    showDialog("账号", '<div class="account-panel"><div><span class="sub">当前登录</span><strong data-native>' +
      e(accountName) + '</strong></div>' + signOut() + '</div>');
  },
  logout() {
    if (!accountName) return;
    const form = document.createElement("form");
    form.method = "post";
    form.action = "logout";
    const token = document.createElement("input");
    token.type = "hidden";
    token.name = "csrf";
    token.value = document.querySelector('meta[name="solar-csrf"]').content;
    const locale = document.createElement("input");
    locale.type = "hidden";
    locale.name = "lang";
    locale.value = language;
    const view = document.createElement("input");
    view.type = "hidden";
    view.name = "view";
    view.value = phonePage ? "mobile" : "desktop";
    form.append(token, locale, view);
    document.body.append(form);
    form.submit();
  },
  alerts() { showDialog("运维提醒", reminderRows(30)); },
  "demo-info"() { showDialog("演示数据", callout("站点和工单为虚构数据。你录入的内容仅保存在当前浏览器，每位访客都可独立试用。")); },
  "site-form": openSiteForm,
  "site-location"() {
    const form = dialog.querySelector("#editor");
    locate((lat, lng) => {
      if (!form?.isConnected || !dialog.open) return;
      form.elements.lat.value = lat.toFixed(6);
      form.elements.lng.value = lng.toFixed(6);
      toast("已填写当前位置坐标");
    });
  },
  "geo-near"() {
    locate((lat, lng) => {
      location.hash = url("map", { mode: "tasks", lat: lat.toFixed(5), lng: lng.toFixed(5) });
    });
  },
  "ticket-form"(id) { openTicketForm(id); },
  followup(id) { const ticket = getTicket(id); if (ticket) openTicketForm(ticket.siteId, id); },
  assign(id) { openAssign([id]); },
  batch() { openAssign([...bulkSelection]); },
  "review-ticket"(id) {
    const ticket = getTicket(id);
    if (!ticket || ticket.status !== "review") throw Error("当前工单状态已变化，请刷新后重试。");
    showDialog("验收工单", '<div class="review-summary field full"><strong>' + e(ticket.title) +
      '</strong><p>' + e(ticket.notes || "暂无现场处理记录") + '</p>' +
      (ticket.photos?.length || ticket.results?.length ? link("查看完整现场记录", url("ticket", { id: ticket.id }), "text-btn", "arrow-up-right") : '') +
      '</div>', () => actions.transition(id, "done"), (target) => {
        target.querySelector(".review-summary a")?.addEventListener("click", () => dialog.close());
      }, "确认验收");
  },
  transition(id, target) {
    saveChange((next) => {
      const ticket = next.tickets.find((item) => item.id === id);
      if (!ticket || ticket.offline) throw Error("该工单已有本机待恢复记录。");
      const allowed = { assigned: ["working"], review: ["done"], paused: ["new", "assigned", "working"] };
      if (!allowed[ticket.status]?.includes(target)) throw Error("当前工单状态已变化，请刷新后重试。");
      setTicketStatus(next, ticket, target);
    });
    finish("工单状态已更新");
  },
  reason(id, target) {
    const ticket = getTicket(id);
    if (!ticket || ticket.offline) { toast("该工单仍有离线记录待恢复。"); return; }
    const action = target === "paused" ? "暂缓工单" : target === "cancelled" ? "取消工单" : target === "working" ? "退回返工" : "重新打开工单";
    showDialog(action, field("说明原因", area("reason", "", 'required maxlength="500"'), true), (form) => {
      const reason = valueOf(form, "reason");
      if (!reason) throw Error("请填写操作原因。");
      saveChange((next) => setTicketStatus(next, next.tickets.find((item) => item.id === id), target, reason));
      finish("工单状态已更新");
    });
  },
  work: openWork,
  async draft(id, _, button) {
    button.disabled = true;
    try {
      const draft = await collectWork(dialog.querySelector("#editor"), button._previousPhotos, getTicket(id));
      writeDraft(id, draft);
      button._previousPhotos = draft.photos;
      toast("现场草稿已保存在此浏览器");
    } catch (error) { formError(error.message); }
    finally { button.disabled = false; }
  },
  generate() { generatePlans(); },
  plan: openPlan,
  template: openTemplate,
  equipment: equipmentEditor,
  replacement(id, index) { equipmentEditor(id, index, true); },
  part: openPart,
  import: openImport,
  "sites-export": exportSites,
  "template-xlsx"(_, mode) {
    return mode === "update" ? workbook("站点批量更新模板", "站点档案", [["站点编号", "负责人", "巡检周期"], ["PV-0002", "阿南", 90]]) :
      workbook("站点新增模板", "站点档案", [siteColumns, ["PV-9001", "示例站点", "巴蜀府", "农户屋顶", 12, 12.6, 99.9, "阿南", "在管", "", "", "", ""]]);
  },
  "report-export"() { return workbook("光伏运维报告-" + reportMonth, "工单明细", [
    ["工单编号", "站点编号", "站点名称", "工单标题", "类型", "状态", "执行人", "计划日期", "完成日期", "现场记录"],
    ...reportRecords().map((ticket) => [ticket.id, ticket.siteId, getSite(ticket.siteId)?.name, ticket.title, ticket.type,
      statusLabels[ticket.status], ticket.owner, ticket.due, ticket.completed, ticket.notes]),
  ]); },
  print() { window.print(); },
};
