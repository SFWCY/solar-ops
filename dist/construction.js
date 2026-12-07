"use strict";

const getBuild = (id) => db.construction.find((entry) => entry.siteId === id);
const kitFor = (key) => demoKits.find((kit) => kit.id === key);
const buildUrl = (id) => url("buildjob", { id });
const stagePill = (stage) => buildStages[stage] ? pill(buildStages[stage].label, buildStages[stage].color) : pill("未登记建设");
const kitOptions = (selected) => demoKits.map((kit) => opt(kit.name, kit.id, selected)).join("");
function serviceInfo(site) {
  if (!site?.service) return { label: "未登记", shade: "slate", remaining: null };
  const days = serviceDays(today, site.service.end);
  const future = site.service.start > today;
  if (future) return { label: "待生效", shade: "slate", remaining: days };
  if (days <= 0) return { label: "已到期", shade: "red", remaining: days };
  return { label: days <= 90 ? "90 天内到期" : "服务期内", shade: days <= 90 ? "orange" : "green", remaining: days };
}
function serviceSummary(site) {
  const info = serviceInfo(site);
  if (info.remaining === null) {
    return '<span class="sub">' + (site.state === "待移交" ? "并网后待移交" : "未登记服务期") + "</span>";
  }
  return pill(info.label, info.shade) + '<span class="sub num" style="margin-top:4px">' +
    (site.service.start > today ? "起于 " + e(site.service.start) : info.remaining > 0 ? "剩余 " + fmt(info.remaining) + " 天" : "") +
    (info.remaining > 0 ? " · " : "") + "到期 " + e(site.service.end) + "</span>";
}
function servicePanel(site) {
  return panel("7 年运维服务期", site.service ? details([
    ["服务状态", pill(serviceInfo(site).label, serviceInfo(site).shade)],
    ["剩余时间", serviceInfo(site).remaining > 0 && site.service.start <= today
      ? fmt(serviceInfo(site).remaining) + " 天" : "—"],
    ["开始日期", e(site.service.start)], ["到期日期", e(site.service.end)], ["起算依据", e(site.service.source)],
  ]) : empty(site.state === "待移交" ? "并网审核通过后，从施工页发起运维移交。" : "原有站点可补录合同确认的服务开始日期。"),
  site.state === "待移交" ? (getBuild(site.id) ? link("施工详情", buildUrl(site.id), "btn") : "")
    : btn(site.service ? "调整服务期" : "补录服务期", "service-edit", { id: site.id }));
}
function buildTable(jobs) {
  return rows(["住户 / 站点", "当前阶段", "安装大队", "计划安装日", "移交运维"], jobs.map((job) => {
    const site = getSite(job.siteId);
    return [
      link(site.name, buildUrl(site.id), "cell-main") + '<span class="sub">' + e(site.id + " · " + site.region) + "</span>",
      stagePill(job.stage), e(job.team || "待安排"), e(job.installDate || "未排期"),
      job.handoff ? pill("已移交", "green") + ' <span class="sub">' + e(job.handoff.date) + "</span>" : pill("待移交"),
    ];
  }), "当前条件下没有住户记录");
}
function stageContent(record, index, project) {
  const stage = buildStages[index];
  const active = index === project.stage;
  const photos = (record?.photos || []).filter((photo) => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo));
  const display = record ? '<p class="stage-notes">' + e(record.notes || "暂无说明") + "</p>" +
    '<p class="notice-muted num">' + e(record.date + " · " + record.author) +
    (record.updated ? " · 编辑于 " + e(record.updated) : "") + "</p>" +
    (record.evidence.length ? '<p class="notice-muted">资料：' + e(record.evidence.join("、")) + "</p>" : "") +
    (photos.length || record.sample ? '<div class="photo-grid">' +
      photos.map((photo, ix) => '<a href="' + photo + '" download="施工照片-' + (ix + 1) + '.jpg"><img src="' + photo + '" alt="' +
        e(stage.label) + '照片 ' + (ix + 1) + '"></a>').join("") +
      (record.sample ? '<img src="solar.jpg" alt="光伏现场示例照片">' : "") + "</div>" : "") :
      '<p class="notice-muted">留档类别：' + e(stage.evidence.join("、")) + "</p>";
  return '<article class="stage-entry' + (active ? " current" : "") + '"><div class="stage-top"><h3>' + e(stage.label) +
    '</h3><div class="actions">' + (active ? pill("当前阶段", stage.color) : "") +
    (index <= project.stage ? btn(record ? "编辑留档" : "新增留档", "build-stage", { id: project.siteId, value: index }) : "") +
    '</div></div>' + display + '</article>';
}
Object.assign(views, {
  build({ q = "", phase = "", team = "", view = "" }) {
    const query = q.trim().toLowerCase();
    const pending = db.construction.filter((job) => !job.handoff);
    const jobs = db.construction.filter((job) => {
      const site = getSite(job.siteId);
      return (phase === "" || String(job.stage) === phase) && (!team || job.team === team) &&
        (view !== "handoff" || (job.stage === 5 && !job.handoff)) &&
        (!query || [site?.name, site?.region, job.siteId].some((value) => value?.toLowerCase().includes(query)));
    });
    const cards = buildStages.map((stage, index) => '<a class="metric' + (phase === String(index) ? ' chosen' : '') +
      '" href="' + e(url("build", { phase: index, ...(team ? { team } : {}) })) +
      '"><div class="metric-top">' + e(stage.label) + '</div><div class="metric-num">' +
      fmt(db.construction.filter((job) => job.stage === index && (!team || job.team === team)).length) + "</div></a>").join("");
    const filters = '<form class="filters" data-filters>' + search("q", q, "搜索住户、站点编号或区域") +
      filter("team", "安装大队", opt("所有安装大队", "", team) + options(buildTeams, team)) +
      filter("phase", "施工阶段", opt("所有施工阶段", "", phase) + buildStages.map((stage, index) => opt(stage.label, index, phase)).join("")) +
      filter("view", "移交状态", opt("全部移交状态", "", view) + opt("并网通过待移交", "handoff", view)) + '</form>';
    return title("勘查与施工", "共 " + fmt(db.construction.length) + " 户 · 当前待移交 " + fmt(pending.length) +
      " 户 · 并网通过待移交 " + fmt(pending.filter((job) => job.stage === 5).length) + " 户",
      link("施工地图", url("map", { mode: "build" }), "btn", "map") +
      btn("新增勘查", "build-survey", { type: "primary", symbol: "plus" })) +
      '<div class="metrics stage-metrics" aria-label="各施工阶段户数">' + cards + '</div><section class="panel">' +
      filters + buildTable(jobs) + '</section>';
  },

  buildjob({ id }) {
    const job = getBuild(id), site = getSite(id);
    if (!job || !site) return title("施工记录未找到", "", link("返回勘查与施工", url("build"), "btn"));
    const { survey } = job;
    const kit = kitFor(job.kitId);
    const controls = link("施工列表", url("build"), "btn") + navLink(site, true) +
      (job.stage < 5 ? btn("进入下一阶段", "build-stage", { id, value: job.stage + 1, type: "primary", symbol: "check" }) :
        !job.handoff ? btn("移交运维", "build-handoff", { id, type: "primary", symbol: "clipboard-check" }) :
          link("查看运维档案", url("site", { id }), "btn primary", "solar-panel"));
    return title(site.name, id + " · " + site.region + " · " + (job.team || "待安排安装队"), controls) +
      '<div class="grid"><div class="stack">' + panel("施工与并网记录",
        '<div class="stage-list">' + buildStages.map((_, index) => stageContent(job.entries.find((item) => item.stage === index), index, job)).join("") + "</div>"
      ) + '</div><div class="stack">' + panel("前期勘查",
        details([["住户姓名", e(site.contact)], ["电表号", e(survey.meter)], ["勘查日期", e(survey.date)], ["所在区域", e(site.region)],
          ["精确定位", coordinates(site) ? e(site.lat + ", " + site.lng) : ""], ["地址 / 到达说明", e([site.address,site.access].filter(Boolean).join(" · "))],
          ["勘查说明", e(survey.notes)]]) +
        surveyEvidence.map(([key, label]) => '<div class="line-item"><span>' + e(label) + "</span>" +
          (survey.docs[key] ? pill("样例已登记", "green") : pill("待补")) + "</div>").join("") +
        '<p class="notice-muted" style="padding-top:8px">证件仅演示资料登记状态，避免填写真实身份资料。</p>',
        btn("编辑勘查", "build-survey", { id })) +
      panel("安装排期", details([["安装大队", e(job.team)], ["计划安装日期", e(job.installDate)], ["物料套件", e(kit?.name)],
        ["实际出库", e(db.stockMoves.find((move) => move.type === "出库" && move.siteIds.includes(id))?.date || "待出库")]]),
        link("查看当天备货", url("warehouse", job.installDate ? { date: job.installDate } : {}), "btn")) +
      servicePanel(site) + "</div></div>";
  },
});

function openSurvey(id) {
  const job = getBuild(id), site = getSite(id), survey = job?.survey;
  const issued = job && db.stockMoves.some((move) => move.type === "出库" && move.siteIds.includes(id));
  const body = '<p class="notice-muted field full">请使用虚构住户资料。身份证、户口本及房屋影像用样例登记状态体验。</p>' +
    field("站点名称", input("name", site?.name, 'required maxlength="80"')) +
    field("住户姓名（演示）", input("contact", site?.contact, 'required maxlength="45"')) +
    field("区域 / 府", input("region", site?.region, 'required maxlength="40"')) +
    field("电表号（演示）", input("meter", survey?.meter, 'required maxlength="45"')) +
    field("勘查日期", input("date", survey?.date || today, 'type="date" required')) +
    field("安装大队", select("team", opt("待安排", "", job?.team) + options(buildTeams, job?.team))) +
    field("计划安装日", input("installDate", job?.installDate, 'type="date"')) +
    field("物料套件", select("kitId", kitOptions(job?.kitId), issued ? "disabled" : "")) +
    field("纬度", input("lat", site?.lat, 'required type="number" min="-90" max="90" step="any"')) +
    field("经度", input("lng", site?.lng, 'required type="number" min="-180" max="180" step="any"')) +
    '<div class="field full"><div class="actions">' + btn("采集当前位置", "site-location", { symbol: "locate-fixed" }) + '</div></div>' +
    field("详细地址", input("address", site?.address, 'maxlength="150"')) +
    field("到达说明", input("access", site?.access, 'maxlength="300"')) +
    field("勘查记录", area("notes", survey?.notes, 'maxlength="650"'), true) +
    '<fieldset class="evidence-list"><legend>样例资料</legend>' + surveyEvidence.map(([key, label]) =>
      '<label class="check"><input type="checkbox" name="' + key + '"' + (survey?.docs[key] ? " checked" : "") + ">" + label + "</label>").join("") + '</fieldset>';
  showDialog(job ? "编辑勘查和安装排期" : "新增住户勘查", body, (form) => {
    const name = valueOf(form, "name"), contact = valueOf(form, "contact"), region = valueOf(form, "region"), meter = valueOf(form, "meter");
    if (!name || !contact || !region || !meter) throw Error("请输入站点、区域、住户姓名和电表号。");
    const installDate = valueOf(form, "installDate");
    const date = valueOf(form, "date");
    if (!validDate(date) || (installDate && !validDate(installDate))) throw Error("请填写有效日期。");
    const lat = Number(valueOf(form, "lat")), lng = Number(valueOf(form, "lng"));
    if (!valueOf(form, "lat") || !valueOf(form, "lng") || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !Number.isFinite(lat + lng)) {
      throw Error("请填写有效的经纬度。");
    }
    const savedId = saveChange((next) => {
      const record = job ? next.construction.find((item) => item.siteId === id) : { siteId: nextId(next.sites, "PV-", 0, 4), stage: 0, entries: [], handoff: null };
      const hasIssued = next.stockMoves.some((move) => move.type === "出库" && move.siteIds.includes(record.siteId));
      const kitId = hasIssued ? record.kitId : valueOf(form, "kitId");
      const kit = kitFor(kitId);
      if (!kit) throw Error("请选择套件。");
      const target = site ? next.sites.find((item) => item.id === id) :
        { id: record.siteId, equipment: [], state: "待移交", type: "农户屋顶", date: "", owner: "", phone: "" };
      Object.assign(target, { name, contact, region, lat, lng, capacity: kit.capacity, address: valueOf(form, "address"), access: valueOf(form, "access") });
      Object.assign(record, { team: valueOf(form, "team"), installDate, kitId, survey: {
        meter, date, notes: valueOf(form, "notes"), docs: Object.fromEntries(surveyEvidence.map(([key]) => [key, form.has(key)])),
      } });
      if (!job) { next.sites.unshift(target); next.construction.unshift(record); }
      return record.siteId;
    });
    finish("勘查记录已保存", buildUrl(savedId));
  });
}

function openStage(id, rawIndex) {
  const job = getBuild(id);
  const index = Number(rawIndex), stage = buildStages[index];
  if (!job || !stage || index > job.stage + 1) return;
  const current = job.entries.find((record) => record.stage === index);
  const advance = index > job.stage;
  showDialog((advance ? "进入阶段 · " : "编辑留档 · ") + stage.label,
    field("记录日期", input("date", current?.date || today, 'type="date" required max="' + today + '"')) +
    field("登记人员", select("author", owners(tech), "required")) +
    field("施工说明", area("notes", current?.notes, 'required maxlength="1600"'), true) +
    '<fieldset class="evidence-list"><legend>工序资料</legend>' + stage.evidence.map((label, checkbox) =>
      '<label class="check"><input type="checkbox" name="record-' + checkbox + '"' +
      (current?.evidence.includes(label) ? " checked" : "") + ">" + e(label) + "</label>").join("") + "</fieldset>" +
    field("添加照片（最多 3 张，限测试图片）", '<input name="photos" type="file" accept="image/*" multiple>' +
      (current?.photos?.length ? '<span class="notice-muted">已有照片将保留，选择新文件可替换。</span>' : ""), true) +
    '<label class="check field full" style="display:flex"><input type="checkbox" name="sample"' +
      (current?.sample ? " checked" : "") + '>附上光伏现场示例照片</label>', async (form, target) => {
    const files = [...target.elements.photos.files];
    if (files.length > 3) throw Error("每条施工记录最多 3 张照片。");
    const photos = files.length ? await Promise.all(files.map(jpeg)) : current?.photos || [];
    const notes = valueOf(form, "notes"), date = valueOf(form, "date");
    if (!notes || !validDate(date) || date > today) throw Error("请填写说明和实际记录日期。");
    saveChange((next) => {
      const project = next.construction.find((item) => item.siteId === id);
      if (advance && project.stage !== index - 1) throw Error("施工阶段已更新，请刷新后重试。");
      const record = {
        stage: index, date, notes, photos, evidence: stage.evidence.filter((_, offset) => form.has("record-" + offset)),
        sample: form.has("sample"), author: valueOf(form, "author"), ...(current ? { updated: today } : {}),
      };
      const slot = project.entries.findIndex((item) => item.stage === index);
      if (slot < 0) project.entries.push(record); else project.entries[slot] = record;
      if (advance) project.stage = index;
      if (index === 2) next.sites.find((item) => item.id === id).date = date;
    });
    finish(advance ? "阶段已更新 · " + stage.label : "工序留档已保存");
  });
}
function openHandoff(id) {
  const job = getBuild(id);
  if (!job || job.stage !== 5 || job.handoff) return;
  const approved = job.entries.find((entry) => entry.stage === 5)?.date;
  showDialog("并网审核通过 · 移交运维",
    field("运维负责人", select("owner", owners("", "选择承接人"), "required")) +
    field("服务开始日期", input("date", today, 'type="date" required min="' + e(approved) + '" max="' + today + '"')) +
    '<p class="notice-muted field full">沿用同一站点档案。演示以移交日期起算 7 个自然年，合同口径待确认。</p>', (form) => {
    const date = valueOf(form, "date"), owner = valueOf(form, "owner");
    if (!validDate(date) || (approved && date < approved) || date > today) throw Error("移交日期需在并网通过日与今天之间。");
    saveChange((next) => {
      const project = next.construction.find((item) => item.siteId === id);
      if (project.stage !== 5 || project.handoff) throw Error("当前站点已移交，或并网阶段已变化。");
      const site = next.sites.find((item) => item.id === id);
      project.handoff = { date, owner };
      Object.assign(site, { state: "在管", owner, service: makeService(date, "施工移交") });
    });
    finish("站点已移交，7 年服务期已建立", url("site", { id }));
  });
}
function openService(id) {
  const site = getSite(id);
  if (!site || site.state === "待移交") return;
  showDialog("登记 7 年运维服务期",
    field("合同确认的服务开始日", input("start", site.service?.start || today, 'type="date" required')) +
    field("补录依据 / 调整原因", input("source", "", 'required maxlength="120"')) +
    '<p class="notice-muted field full">系统按开始日计算 7 个自然年的到期日期。</p>', (form) => {
    const start = valueOf(form, "start"), source = valueOf(form, "source");
    const year = Number(start.slice(0, 4));
    if (!validDate(start) || year < 1900 || year > 9992 || !source) throw Error("请输入有效的服务开始日期和依据。");
    saveChange((next) => { next.sites.find((item) => item.id === id).service = makeService(start, source); });
    finish("运维服务期已保存");
  });
}
Object.assign(actions, {
  "build-survey": openSurvey,
  "build-stage": openStage,
  "build-handoff": openHandoff,
  "service-edit": openService,
});
