"use strict";

const views = {
  overview(params) {
    const activeSites = db.sites.filter((site) => site.state === "在管").length;
    const duePlans = db.plans.filter((plan) => plan.active && plan.date >= today && plan.date <= d(14)).length;
    const chartData = Array.from({ length: 7 }, (_, index) => {
      const date = d(index - 6);
      return [date, db.tickets.filter((ticket) => ticket.status === "done" && ticket.completed === date).length];
    });
    const max = Math.max(1, ...chartData.map(([, count]) => count));
    const chart = '<div class="chart">' + chartData.map(([date, count]) => '<div><b style="height:' +
      Math.round(count / max * 85) + 'px">' + (count || "") + "</b><span>" + date.slice(5).replace("-", "/") + "</span></div>").join("") + "</div>";
    const links = [
      ["solar-panel", activeSites, "在管站点", url("sites", { s: "在管" })],
      ["clipboard-list", db.tickets.filter(isOpen).length, "当前待办", url("tickets", { s: "open" })],
      ["calendar-check", duePlans, "近 14 天应巡检", url("plans", { due: "soon" })],
      ["warehouse", stockAlerts().length, "低库存型号", url("warehouse", { tab: "stock" })],
    ];
    const indicators = links.map(([symbol, count, name, href]) => '<a href="' + e(href) +
      '"><span class="overview-indicator-icon">' + icon(symbol) + '</span><span><small>' + e(name) +
      '</small><b class="num">' + fmt(count) + '</b></span>' + icon("arrow-up-right") + '</a>').join("");
    return '<div class="overview-page"><div class="ops-head"><div><p>' + icon("calendar-days") +
      '<span>' + e(visitDate()) + '</span><span class="ops-timezone" data-native>ICT</span></p><h1>运营总览</h1></div>' +
      '<div class="actions">' + link("地图调度", url("map", { mode: "tasks" }), "btn", "map") +
      btn("新建工单", "ticket-form", { type: "primary", symbol: "plus" }) + '</div></div>' +
      '<section id="dispatch-console" class="dispatch-console" aria-label="调度工作区">' + overviewDispatch(params) + '</section>' +
      '<nav class="overview-indicators" aria-label="运维指标">' + indicators + '</nav>' +
      '<div class="grid overview"><div class="stack">' +
      panel("站点分布", '<div id="map" class="map preview" aria-label="站点地图预览"></div>' +
        '<div class="map-note">' + legend() + "</div>", link("打开地图", url("map"), "text-btn", "arrow-up-right")) +
      panel("近 7 天完成工单", chart) + '</div><div class="stack">' +
      panel("调度提醒", reminderRows(3), btn("全部提醒", "alerts", { type: "quiet" })) +
      panel("建设与服务", '<nav class="ops-links" aria-label="运营快捷入口">' +
        link("查看施工进度", url("build"), "ops-link", "hard-hat") +
        link("当日安装备货", url("warehouse"), "ops-link", "package") +
        link("运维服务期地图", url("map", { mode: "service" }), "ops-link", "map") + '</nav>') + '</div></div></div>';
  },

  sites(params) {
    const { q = "", r = "", s = "" } = params;
    const regions = [...new Set(db.sites.map((site) => site.region))].filter(Boolean).sort();
    const query = q.trim().toLowerCase();
    const matching = db.sites.filter((site) =>
      (!r || site.region === r) && (!s || site.state === s) &&
      (!query || [site.id, site.name, site.contact, site.phone, ...site.equipment.map((device) => device.serial)]
        .some((value) => [value, tr(value)].some((text) => String(text || "").toLowerCase().includes(query)))));
    const last = Math.max(1, Math.ceil(matching.length / 15));
    const page = Math.min(last, Math.max(1, parseInt(params.p, 10) || 1));
    const filters = '<form class="filters" data-filters>' + search("q", q, "搜索站名、编号、联系人或设备序列号") +
      filter("r", "筛选区域", opt("所有区域", "", r) + options(regions, r)) +
      filter("s", "筛选服务状态", opt("所有状态", "", s) + options(["在管", "待移交", "暂停", "终止服务"], s)) + '</form>';
    const pageSites = matching.slice((page - 1) * 15, page * 15);
    const table = phonePage ? recordList(pageSites.map((site) => [
      url("site", { id: site.id }), "solar-panel", site.name, [site.id, site.region, site.capacity + " kWp"],
      pill(site.state, site.state === "在管" ? "green" : "slate"),
    ]), "没有符合筛选条件的站点") :
      rows(["站点 / 编号", "区域", "类型", "装机容量", "负责人", "服务状态", "服务期"], pageSites.map((site) => [
      siteLink(site, "cell-main") + '<span class="sub">' + e(site.id) + "</span>", e(site.region), e(site.type),
      e(site.capacity) + " kWp", e(site.owner || "未分配"), pill(site.state, site.state === "在管" ? "green" : "slate"), serviceSummary(site),
    ]), "没有符合筛选条件的站点");
    const transfer = btn("Excel 导入", "import", { symbol: "upload" }) +
      btn("导出 Excel", "sites-export", { symbol: "download" });
    const tools = phonePage ? '<details class="inline-menu"><summary class="btn">' + icon("ellipsis") +
      '更多操作</summary><div>' + transfer + '</div></details>' : transfer;
    return title("站点档案", phonePage ? "" : "管理站点位置、联系人、设备和历次运维记录。",
      tools + btn("新增站点", "site-form", { type: "primary", symbol: "plus" })) +
      '<section class="panel">' + filters + table + '<div class="pager"><span>共 ' + fmt(matching.length) + " 个站点 · 第 " +
      page + " / " + last + ' 页</span><div class="actions">' + btn("上一页", "page", { value: page - 1, extra: page <= 1 ? "disabled" : "" }) +
      btn("下一页", "page", { value: page + 1, extra: page >= last ? "disabled" : "" }) + '</div></div></section>';
  },

  site({ id }) {
    const site = getSite(id);
    if (!site) return title("站点未找到", "", link("返回站点档案", url("sites"), "btn"));
    const related = db.tickets.filter((ticket) => ticket.siteId === id);
    const plans = db.plans.filter((plan) => plan.siteId === id && plan.active);
    const equipment = rows(["设备型号", "序列号", "质保到期", "操作"], site.equipment.map((device, index) => [
      e(device.model), e(device.serial), e(device.warranty || "未记录"), btn("编辑", "equipment", { id, value: index }) +
      " " + btn("更换", "replacement", { id, value: index }),
    ]), "此站点还未登记设备");
    const replacements = db.replacements.filter((entry) => entry.siteId === id);
    return title(site.name, id + " · " + site.region + " · " + site.type,
      link("站点列表", url("sites"), "btn") + btn("编辑档案", "site-form", { id }) + navLink(site, true) +
      (getBuild(id) ? link("施工记录", buildUrl(id), "btn", "hard-hat") : "") +
      (site.state === "在管" ? btn("登记报修", "ticket-form", { id, type: "primary", symbol: "plus" }) : "")) +
      '<div class="stack"><div class="grid equal">' + panel("站点信息", details([
        ["服务状态", pill(site.state, site.state === "在管" ? "green" : "slate")],
        ["装机容量", e(site.capacity) + " kWp"], ["运维负责人", e(site.owner)], ["安装日期", e(site.date)],
        ["联系人", e(site.contact)], ["电话", site.phone ? link(site.phone, "tel:" + site.phone.replace(/[^+\d]/g, "")) : ""],
        ["地址", e(site.address)], ["坐标", coordinates(site) ? site.lat + ", " + site.lng : ""],
        ["到达说明", e(site.access)], ["下次巡检", e(plans.map((plan) => plan.date).sort()[0])],
      ])) + panel("工单与巡检", related.slice(0, 8).map((ticket) =>
        '<div class="line-item"><div>' + ticketLink(ticket) + '<p>' + e(ticket.id) + " · " + e(ticket.due) + "</p></div>" + status(ticket) + "</div>"
      ).join("") || empty("此站点还没有工单"), link("全部关联工单", url("tickets", { site: id }), "text-btn")) + "</div>" +
      servicePanel(site) + panel("设备档案", equipment, btn("登记设备", "equipment", { id, symbol: "plus" }), true) +
      panel("设备更换历史", rows(["日期", "原设备", "新设备", "关联工单", "说明"], replacements.map((entry) => [
        e(entry.date), e(entry.oldSerial), e(entry.serial), e(entry.ticketId || "—"), e(entry.notes),
      ]), "此站点暂无设备更换记录"), "", true) + '</div>';
  },

  tickets(params) {
    const { s = "", t = "", q = "", owner = "", site = "" } = params;
    const matching = db.tickets.filter((ticket) =>
      (!s || (s === "open" ? isOpen(ticket) : s === "late" ? isOverdue(ticket) : s === "today" ? isOpen(ticket) && ticket.due === today : ticket.status === s)) &&
      (!t || ticket.type === t) && (!owner || ticket.owner === owner) && (!site || ticket.siteId === site) &&
      (!q || [ticket.title, ticket.id, getSite(ticket.siteId)?.name].some((value) =>
        [value, tr(value)].some((text) => String(text || "").toLowerCase().includes(q.trim().toLowerCase())))));
    const filters = '<form class="filters" data-filters>' + search("q", q, "搜索工单编号、标题或站点") +
      filter("s", "筛选工单状态", opt("全部状态", "", s) + opt("当前待办", "open", s) + opt("今天到期", "today", s) + opt("已逾期", "late", s) +
        Object.entries(statusLabels).map(([key, label]) => opt(label, key, s)).join("")) +
      filter("t", "筛选任务类型", opt("全部类型", "", t) + options(ticketTypes, t)) +
      filter("owner", "筛选执行人", owners(owner, "全部执行人")) +
      (site ? '<input type="hidden" name="site" value="' + e(site) + '">' : "") +
      (q || s || t || owner || site ? link("清除筛选", url("tickets"), "text-btn", "x") : "") + "</form>";
    const list = phonePage ? recordList(matching.map((ticket) => [
      url("ticket", { id: ticket.id }), ticket.type === "定期巡检" ? "clipboard-check" : "wrench", ticket.title,
      [ticket.id, getSite(ticket.siteId)?.name, ticket.due || "待排期"], status(ticket), isOverdue(ticket),
    ]), "没有符合筛选条件的工单") :
      rows(["选择", "任务 / 站点", "类型", "优先级", "状态", "计划日期", "执行人"], matching.map((ticket) => [
        ["new", "assigned"].includes(ticket.status)
          ? '<input type="checkbox" data-mark-ticket="' + e(ticket.id) + '" aria-label="选择 ' + e(ticket.id) + '"' + (bulkSelection.has(ticket.id) ? " checked" : "") + ">" : "",
        ticketLink(ticket, "cell-main") + '<span class="sub">' + e(ticket.id) + " · " + e(getSite(ticket.siteId)?.name) + "</span>",
        e(ticket.type), priorityTag(ticket), status(ticket),
        e(ticket.due || "未排期") + (isOverdue(ticket) ? " " + pill("逾期", "red") : ""), e(ticket.owner || "待分配"),
      ]), "没有符合筛选条件的工单");
    const batch = phonePage ? "" : btn("批量派工（" + bulkSelection.size + "）", "batch",
      { extra: bulkSelection.size ? "" : "disabled" });
    return title("工单管理", site ? "关联站点 · " + (getSite(site)?.name || site) :
      phonePage ? "" : "记录报修、安排上门、跟踪现场处理与验收。", batch +
      btn("新建工单", "ticket-form", { id: site, type: "primary", symbol: "plus" })) +
      '<section class="panel">' + filters + '<div class="list-summary">共 ' + fmt(matching.length) +
      ' 张工单</div>' + list + "</section>";
  },

  ticket({ id }) {
    const ticket = getTicket(id);
    if (!ticket) return title("工单未找到", "", link("返回工单管理", url("tickets"), "btn"));
    const site = getSite(ticket.siteId);
    const ctl = (label, action, opts) => btn(label, action, { id, ...opts });
    const secondary = [];
    if (["assigned", "paused", "working"].includes(ticket.status)) {
      secondary.push(ctl("转派 / 改期", "assign", { symbol: "calendar-cog" }));
    }
    if (ticket.status === "review") secondary.push(ctl("退回返工", "reason", { value: "working", symbol: "undo-2" }));
    if (["assigned", "working"].includes(ticket.status)) secondary.push(ctl("暂缓", "reason", { value: "paused", symbol: "pause" }));
    if (isOpen(ticket) && ticket.status !== "review") secondary.push(ctl("取消工单", "reason", { value: "cancelled", type: "danger", symbol: "x-circle" }));
    if (!isOpen(ticket)) secondary.push(ctl("重新打开", "reason", { value: ticket.owner ? "assigned" : "new", symbol: "rotate-ccw" }));
    const menu = secondary.length ? '<details class="inline-menu ticket-menu"><summary class="btn">' +
      icon("ellipsis") + '更多操作</summary><div>' + secondary.join("") + '</div></details>' : "";
    const draft = getDraft(id);
    const photos = (ticket.photos || []).filter((photo) => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo));
    return '<div class="ticket-context">' + link("工单列表", url("tickets", phonePage ? { owner: tech } : {}), "text-btn", "arrow-left") +
      '<span class="num">' + e(ticket.id) + '</span></div>' +
      title(ticket.title, ticket.type + " · " + ticket.source, menu + ticketNextAction(ticket)) +
      ticketProgress(ticket) +
      (ticket.offline ? callout("现场记录已保存在这台设备，联网后恢复提交。", "warn") : "") +
      (draft ? callout("这台设备有一份现场草稿，可以继续填写。") : "") +
      (ticket.followupNeeded && !db.tickets.some((item) => item.parent === id) ? callout("该巡检记录了异常，可在现场记录中开关联维修单。", "warn") : "") +
      '<div class="grid ticket-columns"><div class="stack ticket-work">' + panel("任务信息",
      '<p class="ticket-description">' + e(ticket.description) + '</p>' + details([
        ["执行人", e(ticket.owner || "待分配")], ["计划日期", e(ticket.due || "待排期")], ["登记日期", e(ticket.created)],
        ["验收要求", ticket.review ? "负责人验收" : "现场确认即可"],
        ["关联来源", ticket.parent ? link(ticket.parent, url("ticket", { id: ticket.parent })) : e(ticket.planId)],
      ])) + panel("现场记录", ticket.notes ? '<p style="white-space:pre-wrap">' + e(ticket.notes) + "</p>" +
        (ticket.results || []).map((inspection, index) => '<div class="line-item"><span>' + e(ticket.checks[index]) +
          "</span>" + pill(inspection, inspection === "异常" ? "orange" : "green") + "</div>").join("") +
        (photos.length ? '<div class="photo-grid">' + photos.map((photo, index) =>
          '<a href="' + photo + '" download="现场照片-' + (index + 1) + '.jpg"><img src="' + photo + '" alt="现场照片 ' + (index + 1) + '"></a>').join("") + "</div>" : "")
        : empty("现场处理结果将在此归档"), ticket.notes && ticket.checks.length ? ctl("开关联维修单", "followup", { symbol: "plus" }) : "") +
      '</div><div class="ticket-site">' + panel("到达站点", site ? '<p class="ticket-site-link">' +
        icon("map-pin") + siteLink(site) + '</p>' + details([
        ["区域与地址", e(site.address || site.region)], ["到达说明", e(site.access)], ["联系人", e(site.contact)],
        ["坐标", coordinates(site) ? site.lat + ", " + site.lng : "待补坐标"],
      ]) + '<div class="actions">' + navLink(site, true) +
        link("附近待办", url("map", { near: site.id, mode: "tasks" }), "btn", "map-pin") + "</div>" : empty("未找到站点")) +
      '</div><div class="ticket-history">' + panel("操作历史", timeline(ticket.log || [])) + '</div></div>';
  },

  plans(params) {
    const isTemplate = params.tab === "templates";
    const tabs = '<div class="tabs">' + link("巡检计划", url("plans"), "tab" + (!isTemplate ? " is-on" : "")) +
      link("巡检模板", url("plans", { tab: "templates" }), "tab" + (isTemplate ? " is-on" : "")) + "</div>";
    const actions = isTemplate ? btn("新建模板", "template", { type: "primary", symbol: "plus" }) :
      btn("运行本轮调度", "generate", { symbol: "alarm-clock" }) + btn("新建计划", "plan", { type: "primary", symbol: "plus" });
    const selected = db.plans.filter((plan) => !params.due || (plan.active && plan.date >= today && plan.date <= d(14)));
    return title("巡检计划", "按固定周期或实际完工时间排下一次作业，并用检查清单记录现场结果。", actions) + tabs +
      (isTemplate ? panel("标准检查清单", rows(["模板", "任务类型", "检查项", "操作"], db.templates.map((template) => [
        e(template.name), e(template.type), e(template.items.join(" · ")), btn("编辑", "template", { id: template.id }),
      ])), "", true) : callout("提前 14 天生成工单，提前 7 天提醒排期，提前 1 天提醒执行。演示站进入页面时或点击「运行本轮调度」执行。") +
        panel(params.due ? "近 14 天应巡检" : "周期计划", rows(["计划 / 站点", "周期", "下次应做", "负责人", "状态", "本期工单", "操作"], selected.map((plan) => {
          const ticket = db.tickets.find((item) => item.planId === plan.id && item.occurrence === plan.date);
          return [
            '<strong class="cell-main">' + e(plan.name) + "</strong>" + (getSite(plan.siteId) ? siteLink(getSite(plan.siteId)) : ""),
            e(plan.mode) + " · " + e(plan.cycle) + " 天", e(plan.date), e(plan.owner || "待派单"), pill(plan.active ? "启用" : "暂停", plan.active ? "green" : ""),
            ticket ? link(ticket.id, url("ticket", { id: ticket.id })) : "—", btn("编辑", "plan", { id: plan.id }),
          ];
        })), params.due ? link("全部计划", url("plans"), "text-btn") : "", true));
  },

  map(params) {
    const { mode = "sites", k = "", near = "", radius = "10", when = "30", focus = "", phase = "", term = "" } = params;
    const building = mode === "build", service = mode === "service";
    const nearby = building || service ? null : nearbyOrigin(params);
    const results = mapItems(params);
    const site = getSite(focus) || (nearby ? getSite(near) : null);
    const facets = building ? filter("phase", "施工阶段", opt("所有阶段", "", phase) +
      buildStages.map((entry, index) => opt(entry.label, index, phase)).join("")) : service ?
      filter("term", "服务期状态", opt("全部服务期状态", "", term) + opt("服务期内", "green", term) +
        opt("90 天内到期", "orange", term) + opt("已到期", "red", term) + opt("未登记或待生效", "slate", term)) :
      filter("k", "任务类型", opt("所有任务", "", k) + opt("待巡检", "inspect", k) + opt("待维修", "repair", k)) +
      (mode === "tasks" || nearby || k ? filter("when", "任务时间", opt("未来 30 天及逾期", "30", when) +
        opt("今天及逾期", "0", when) + opt("未来 7 天及逾期", "7", when)) : "");
    const filters = '<form class="filters" data-filters>' + filter("mode", "地图模式", opt("站点地图", "sites", mode) +
      opt("任务地图", "tasks", mode) + opt("施工阶段地图", "build", mode) + opt("7 年服务期地图", "service", mode)) +
      facets + (nearby ? '<input type="hidden" name="near" value="' + e(near) + '">' +
        (near ? "" : '<input type="hidden" name="lat" value="' + e(params.lat) + '"><input type="hidden" name="lng" value="' + e(params.lng) + '">') +
        filter("radius", "搜索半径", opt("5 公里内", "5", radius) + opt("10 公里内", "10", radius) + opt("30 公里内", "30", radius)) +
        link("清除附近筛选", url("map", { mode, k, when }), "text-btn") : "") +
      (focus ? '<input type="hidden" name="focus" value="' + e(focus) + '">' : "") + '</form>';
    const visible = results.filter((item) => mode !== "sites" || k || nearby || item.site.equipment.length || item.tasks.length)
      .sort((a, b) => service && !term ? Number(Boolean(b.site.service)) - Number(Boolean(a.site.service)) : 0).slice(0, 14);
    const detailsLink = (entry) => building ? buildUrl(entry.id) : url("site", { id: entry.id });
    const list = visible.map(({ site: entry, tasks, distance, project }) =>
      '<div class="line-item"><div><a href="' + e(url("map", { ...params, focus: entry.id })) + '">' + e(entry.name) +
      '</a><p>' + e(entry.region) + (distance == null ? "" : " · " + distance.toFixed(1) + " km") +
      (tasks.length && !building && !service ? " · " + tasks.length + " 项待办" : "") + '</p></div><div>' +
      (building ? stagePill(project.stage) : service ? serviceSummary(entry) : link("详情", detailsLink(entry), "sub")) + '</div></div>'
    ).join("") || empty("当前筛选范围内没有站点或任务");
    const legends = building ? buildStages.map((entry) => [entry.color, entry.label]) : service ?
      [["green", "服务期内"], ["orange", "90 天内到期"], ["red", "已到期"], ["slate", "未登记或待生效"]] : null;
    const legendBar = legends ? '<div class="legend">' + legends.map(([color, label]) =>
      '<span><b class="' + color + '"></b>' + e(label) + '</span>').join("") + "</div>" : legend();
    return title("运维地图", "查看施工进度、服务期限和运维任务，点击站点可打开 Google Maps 导航。",
      btn("用我的位置找附近", "geo-near", { symbol: "locate-fixed" })) +
      '<div class="grid"><section class="panel">' + filters + '<div id="map" class="map" aria-label="运维地图"></div>' +
      '<div class="panel-inner first"><div class="map-note">' + legendBar + '<span class="sub">' + fmt(results.length) + " 个站点</span></div></div></section>" +
      '<div class="stack">' + (site ? panel(site.name, '<p class="notice-muted">' + e(site.address || site.region) + '</p>' +
        (building ? '<p>' + stagePill(getBuild(site.id)?.stage) + '</p>' : service ? serviceSummary(site) : "") +
        '<div class="actions" style="margin-top:9px">' + navLink(site, true) +
        link(building ? "施工详情" : "站点详情", detailsLink(site), "btn") +
        link("查附近待办", url("map", { mode: "tasks", near: site.id }), "btn") + '</div>' +
        db.tickets.filter((ticket) => ticket.siteId === site.id && isOpen(ticket)).map((ticket) =>
          '<div class="line-item">' + ticketLink(ticket) + status(ticket) + "</div>").join("")) : "") +
        panel(nearby ? nearby.name + "附近待办" : "站点与任务", list) + "</div></div>";
  },

  dispatch(params) {
    const start = /^\d{4}-\d{2}-\d{2}$/.test(params.start || "") && !isNaN(Date.parse(params.start)) ? params.start : today;
    const dates = Array.from({ length: 7 }, (_, index) => dayShift(start, index));
    const pending = db.tickets.filter((ticket) => ticket.status === "new");
    const week = '<div class="table-wrap"><div class="calendar">' + dates.map((date) =>
      '<section class="calendar-day"><h3>' + date.slice(5).replace("-", "/") + (date === today ? " · 今日" : "") + "</h3>" +
      db.tickets.filter((ticket) => ticket.due === date && ticket.owner && isOpen(ticket)).map((ticket) =>
        '<a href="' + url("ticket", { id: ticket.id }) + '"><b>' + e(ticket.owner) + "</b><br>" + e(ticket.title) + "</a>"
      ).join("") + "</section>").join("") + "</div></div>";
    return title("人员调度", "安排待派工单、查看接下来七天的排期和人员负荷。", link("地图调度", url("map", { mode: "tasks" }), "btn", "map")) +
      '<div class="stack">' + panel("作业排期", week, link("前一周", url("dispatch", { start: dayShift(start, -7) }), "btn") +
        link("回到今天", url("dispatch"), "btn") + link("后一周", url("dispatch", { start: dayShift(start, 7) }), "btn"), true) +
      '<div class="grid equal">' + panel("待派工单", pending.map((ticket) =>
        '<div class="line-item"><div>' + ticketLink(ticket) + "<p>" + e(getSite(ticket.siteId)?.name) + " · " + e(ticket.due) + "</p></div>" +
        btn("派工", "assign", { id: ticket.id }) + "</div>").join("") || empty("当前没有待派工单"),
        link("批量安排", url("tickets", { s: "new" }), "text-btn")) +
      panel("人员负荷", people.map((person, index) => {
        const mine = db.tickets.filter((ticket) => ticket.owner === person && isOpen(ticket));
        return '<div class="line-item"><div><b>' + person + "</b><p>" + teams[index] + " · 本周 " +
          mine.filter((ticket) => dates.includes(ticket.due)).length + " 项</p></div>" +
          link(mine.length + " 项待办", url("tickets", { owner: person, s: "open" }), "text-btn") + "</div>";
      }).join("")) + "</div></div>";
  },

  field({ tab = "" }) {
    const mine = db.tickets.filter((ticket) => ticket.owner === tech);
    const open = mine.filter(isOpen);
    const due = open.filter((ticket) => ticket.due === today);
    const late = open.filter(isOverdue);
    const history = mine.filter((ticket) => !isOpen(ticket));
    const todayList = [...late, ...due];
    const list = (tab === "done" ? [...history] : tab === "all" ? [...open] : todayList)
      .sort((a, b) => tab === "done" ? (b.completed || b.due).localeCompare(a.completed || a.due) :
        (a.due || "9999").localeCompare(b.due || "9999"));
    const next = tab === "" ? list.find((ticket) =>
      !ticket.offline && ["assigned", "working", "paused"].includes(ticket.status)) : null;
    const remaining = next ? list.filter((ticket) => ticket !== next) : list;
    const tabs = [["", "今日及逾期", todayList.length], ["all", "全部待办", open.length], ["done", "作业历史", history.length]]
      .map(([key, label, count]) => '<a class="tab' + (tab === key ? ' is-on" aria-current="page' : '') +
        '" href="' + url("field", key ? { tab: key } : {}) + '"><span>' + e(label) +
        '</span><b class="num">' + fmt(count) + '</b></a>').join("");
    const otherTasks = remaining.length ? '<div class="task-cards">' + remaining.map((ticket) => fieldTask(ticket)).join("") + '</div>' :
      next ? "" : '<section class="panel field-empty">' + icon(tab === "done" ? "history" : "calendar-check") +
        empty(tab === "done" ? "暂无作业历史" : tab === "all" ? "你当前没有待办任务" : "今天没有待处理或逾期任务") +
        (tab ? "" : link("查看全部待办", url("field", { tab: "all" }), "btn", "arrow-right")) + '</section>';
    return '<div class="field-heading"><div><p>' + icon("calendar-days") + '<span>' + e(visitDate()) +
      '</span></p><h1>我的任务</h1></div><label class="field-owner">' + icon("user-round") +
      filter("tech", "切换现场人员", options(people, tech)) + '</label></div>' +
      (!navigator.onLine ? callout("当前离线，可继续填写已加载的任务。照片与记录暂存在本机。", "warn") : "") +
      (next ? fieldTask(next, true) : "") +
      '<div class="field-schedule"><h2>作业安排</h2>' + link("施工任务", url("build"), "text-btn", "hard-hat") +
      '</div><nav class="field-tabs" aria-label="任务筛选">' + tabs + '</nav>' + otherTasks;
  },

  assets({ tab = "" }) {
    const tabs = [["", "质保台账"], ["replacements", "设备更换"], ["parts", "备件消耗"]].map(([key, label]) =>
      link(label, url("assets", key ? { tab: key } : {}), "tab" + (tab === key ? " is-on" : ""))).join("");
    const devices = db.sites.flatMap((site) => site.equipment.map((device, index) => ({ device, site, index })))
      .sort((a, b) => (a.device.warranty || "9999").localeCompare(b.device.warranty || "9999"));
    const controls = tab === "parts" ? btn("登记消耗", "part", { type: "primary", symbol: "plus" }) :
      tab === "replacements" ? link("在站点档案发起更换", url("sites"), "btn") : link("在站点档案登记设备", url("sites"), "btn");
    const content = tab === "parts" ? rows(["日期", "备件", "数量", "站点 / 工单", "经手人", "说明"], db.parts.map((item) => [
      e(item.date), e(item.name), e(item.amount) + " " + e(item.unit), siteLink(getSite(item.siteId)) +
        (item.ticketId ? '<br>' + link(item.ticketId, url("ticket", { id: item.ticketId }), "sub") : ""),
      e(item.actor), e(item.notes),
    ])) : tab === "replacements" ? rows(["日期", "站点", "原设备", "新设备", "工单", "原因"], db.replacements.map((item) => [
      e(item.date), siteLink(getSite(item.siteId)), e(item.oldSerial), e(item.serial), e(item.ticketId), e(item.notes),
    ]), "暂无更换记录。打开任一站点设备档案可登记更换。") :
      rows(["站点", "设备 / 序列号", "质保截止", "提醒", "操作"], devices.map(({ device, site, index }) => [
        siteLink(site), '<strong class="cell-main">' + e(device.model) + '</strong><span class="sub">' + e(device.serial) + "</span>",
        e(device.warranty || "未记录"), !device.warranty ? pill("未登记") : device.warranty < today ? pill("已到期", "red") :
          device.warranty <= d(30) ? pill("30 天内到期", "orange") : pill("质保中", "green"),
        btn("编辑", "equipment", { id: site.id, value: index }),
      ]));
    return title("质保与备件", "查看质保到期提醒，追溯设备更换与现场备件消耗。", controls) +
      '<div class="tabs">' + tabs + '</div><section class="panel">' + content + "</section>";
  },

  reports() {
    const tickets = reportRecords();
    const totals = [["登记", tickets.filter((item) => item.created?.startsWith(reportMonth)).length],
      ["完工", tickets.filter((item) => item.completed?.startsWith(reportMonth) && item.status === "done").length],
      ["仍待办", tickets.filter(isOpen).length], ["当前逾期", tickets.filter(isOverdue).length]];
    const table = rows(["编号", "站点", "工单", "状态", "执行人", "完工日期"], tickets.map((ticket) => [
      e(ticket.id), e(getSite(ticket.siteId)?.name), ticketLink(ticket), status(ticket), e(ticket.owner || "—"), e(ticket.completed || "—"),
    ]), "该统计范围没有登记或完工的工单");
    const heading = (reportSite ? getSite(reportSite)?.name || reportSite : "全部站点") + " · " + reportMonth;
    return title("运维报告", "按月汇总全部站点，或为单个站点生成报告。", btn("导出 Excel 明细", "report-export", { symbol: "download" }) +
      btn("生成 PDF / 打印", "print", { type: "primary", symbol: "printer" })) +
      '<div class="actions" style="margin-bottom:14px">' + field("报告月份", input("reportMonth", reportMonth, 'type="month"')) +
      field("站点范围", select("reportSite", opt("全部站点", "", reportSite) +
        db.sites.map((site) => opt(site.id + " · " + site.name, site.id, reportSite)).join(""))) + "</div>" +
      '<div class="metrics">' + totals.map(([label, count]) => '<div class="metric"><div class="metric-top">' + label +
        '</div><div class="metric-num">' + count + "</div></div>").join("") + '</div>' + panel("运维明细 · " + heading, table, "", true) +
      '<article class="report-print"><h1>光伏运维月报</h1><p>' + e(heading) + ' · 泰国时间 · 演示数据</p><p>' +
      totals.map(([label, count]) => label + " " + count).join("　") + "</p>" + table + "</article>";
  },

  prd() {
    return title("产品需求文档", "分布式光伏建设与运维管理系统 · V2.0 评审稿",
      '<a class="btn primary" href="' + documentSource() + '" download="Solar-Ops-PRD-' + language + '.md">' + icon("download") + '下载 Markdown</a>') +
      '<div class="doc-layout"><article id="document" class="panel document"><p>正在加载产品需求文档…</p></article><aside id="doc-menu" class="panel doc-menu" aria-label="文档目录"></aside></div>';
  },
};

function overviewDispatch({ queue = "", work = "" }) {
  const opened = db.tickets.filter(isOpen);
  const queues = [
    ["", "今天到期", opened.filter((ticket) => ticket.due === today), "today"],
    ["late", "已逾期", opened.filter(isOverdue), "late"],
    ["review", "待验收", opened.filter((ticket) => ticket.status === "review"), "review"],
    ["new", "待派单", opened.filter((ticket) => ticket.status === "new"), "new"],
  ];
  const [selected, , entries, filterBy] = queues.find(([key]) => key === queue) || queues[0];
  const visible = [...entries].sort((a, b) => {
    const priority = { 紧急: 2, 高: 1 };
    return (priority[b.priority] || 0) - (priority[a.priority] || 0) ||
      (a.due || "9999").localeCompare(b.due || "9999");
  }).slice(0, 6);
  const current = visible.find((ticket) => ticket.id === work) || visible[0];
  const queueTabs = queues.map(([key, label, items]) => '<a class="queue-tab" href="' +
    url("overview", key ? { queue: key } : {}) + '" aria-controls="dispatch-console"' +
    (key === selected ? ' aria-current="page"' : '') + '><span>' + e(label) + '</span><b class="num">' +
    fmt(items.length) + '</b></a>').join("");
  const queueList = visible.length ? visible.map((ticket) => {
    const site = getSite(ticket.siteId);
    return '<a class="queue-row" href="' + url("overview", { ...(selected ? { queue: selected } : {}), work: ticket.id }) +
      '" aria-controls="dispatch-preview"' + (ticket === current ? ' aria-current="true"' : '') + '>' +
      '<span class="queue-type' + (ticket.priority === "紧急" ? ' urgent' : '') + '">' +
      icon(ticket.type === "定期巡检" ? "clipboard-check" : "wrench") + '</span>' +
      '<span class="queue-description"><strong>' + e(ticket.title) + '</strong><small>' +
      e(ticket.id + " · " + (site?.name || "")) + '</small></span>' + status(ticket) + icon("chevron-right") + '</a>';
  }).join("") : '<div class="queue-empty">' + icon("check-circle-2") + empty("这里没有待处理工单") +
    link("查看当前待办", url("tickets", { s: "open" }), "text-btn", "arrow-right") + '</div>';
  const site = current && getSite(current.siteId);
  const preview = current ? '<div class="dispatch-caption"><span class="num">' + e(current.id) + '</span>' +
    status(current) + priorityTag(current) + '</div><h2>' + e(current.title) + '</h2>' +
    (site ? '<p class="dispatch-location">' + icon("map-pin") + siteLink(site) + '</p>' : '') +
    '<p class="dispatch-note">' + e(current.status === "review" ? current.notes || current.description : current.description) + '</p>' +
    '<dl class="dispatch-facts"><div><dt>执行人</dt><dd>' + e(current.owner || "待分配") + '</dd></div>' +
    '<div><dt>计划日期</dt><dd class="num">' + e(current.due || "待排期") + '</dd></div></dl>' +
    '<div class="actions">' + ticketNextAction(current) +
    link("工单详情", url("ticket", { id: current.id }), "btn", "arrow-up-right") + '</div>' :
    '<div class="dispatch-empty">' + icon("clipboard-check") + '<p>当前队列已清空</p></div>';
  return '<div class="dispatch-list"><div class="dispatch-list-head"><h2>调度队列</h2>' +
    link("查看该组工单", url("tickets", { s: filterBy }), "text-btn", "arrow-up-right") + '</div>' +
    '<nav class="queue-tabs" aria-label="调度队列">' + queueTabs + '</nav><div class="queue-list">' + queueList +
    '</div></div><article id="dispatch-preview" class="dispatch-preview" aria-label="工单预览">' + preview + '</article>';
}

function ticketNextAction(ticket, field = false) {
  const { id, status: stage } = ticket;
  const options = { id, type: "primary" };
  if (ticket.offline) return "";
  switch (stage) {
    case "new": return btn("安排派工", "assign", { ...options, symbol: "user-round-plus" });
    case "assigned": return btn("开始处理", "transition", { ...options, value: "working", symbol: "play" });
    case "working": return btn(field ? "现场记录" : "填写现场记录", "work", { ...options, symbol: "clipboard-pen" });
    case "review": return field ? "" : btn("验收通过", "review-ticket", { ...options, symbol: "check" });
    case "paused": return btn("恢复处理", "transition", {
      ...options, value: ticket.resumeStatus || (ticket.owner ? "assigned" : "new"), symbol: "play",
    });
    default: return "";
  }
}

function ticketProgress(ticket) {
  const stages = [
    ["new", "登记"], ["assigned", "派工"], ["working", "现场处理"],
    ...(ticket.review ? [["review", "验收"]] : []), ["done", "完工"],
  ];
  const state = ticket.status === "paused" ? ticket.resumeStatus || (ticket.owner ? "assigned" : "new") : ticket.status;
  const current = stages.findIndex(([stage]) => stage === state);
  const steps = current < 0 ? "" : '<ol>' + stages.map(([, label], index) =>
    '<li class="' + (index < current ? "complete" : index === current ? "current" : "") + '"' +
    (index === current ? ' aria-current="step"' : '') + '><span class="step-point">' +
    (index < current ? icon("check") : "") + '</span><span>' + e(label) + '</span></li>').join("") + '</ol>';
  return '<section class="ticket-progress" aria-label="工单进度"><div class="ticket-progress-status">' +
    status(ticket) + priorityTag(ticket) + (isOverdue(ticket) ? pill("已逾期", "red") : "") + '</div>' + steps + '</section>';
}

function fieldTask(ticket, featured = false) {
  const site = getSite(ticket.siteId);
  const nextAction = ticketNextAction(ticket, true);
  const heading = featured ? '<p class="field-next-label">' + icon(ticket.status === "working" ? "clipboard-pen" : "route") +
    (ticket.status === "working" ? "继续现场作业" : "下一项任务") + '</p>' : "";
  return '<article class="panel task' + (featured ? ' field-featured' : '') + (isOverdue(ticket) ? ' is-late' : '') +
    '">' + heading + '<div class="field-task-meta"><span class="num">' + e(ticket.id) + '</span>' + status(ticket) +
    (isOverdue(ticket) ? pill("逾期", "red") : "") + '</div><h2>' + ticketLink(ticket) + '</h2>' +
    (site ? '<p class="field-site">' + icon("map-pin") + '<span>' + e(site.name) + '</span></p>' : "") +
    '<p class="field-site">' + icon("calendar-days") + '<span>' + e(ticket.due || "待排期") + '</span></p>' +
    (site?.access && (featured || !nextAction) ? '<p class="field-access">' + e(site.access) + '</p>' : '') +
    '<div class="actions">' + (nextAction || link("任务详情", url("ticket", { id: ticket.id }), "btn", "arrow-up-right")) +
    (coordinates(site) ? navLink(site, true) : '') + '</div></article>';
}

function recordList(entries, message) {
  return entries.length ? '<div class="record-list">' + entries.map(([href, symbol, name, metadata, state, late]) =>
    '<a class="record-row' + (late ? " is-late" : "") + '" href="' + e(href) + '"><span class="queue-type">' +
    icon(symbol) + '</span><span class="record-body"><strong>' + e(name) + '</strong><small>' +
    e(metadata.filter(Boolean).join(" · ")) + '</small><span class="record-state">' +
    state + (late ? pill("逾期", "red") : "") + '</span></span>' + icon("chevron-right") + '</a>').join("") +
    '</div>' : empty(message);
}

function reportRecords() {
  return db.tickets.filter((item) => (!reportSite || reportSite === item.siteId) &&
    (item.created?.startsWith(reportMonth) || item.completed?.startsWith(reportMonth)));
}
function legend() {
  return '<div class="legend"><span><b class="green"></b>普通站点</span><span><b class="orange"></b>待巡检</span><span><b class="red"></b>待维修</span></div>';
}
function reminders() {
  const late = db.tickets.filter(isOverdue).map((ticket) => [ticket.title, "工单逾期 · " + ticket.due, url("ticket", { id: ticket.id }), "red"]);
  const plans = db.plans.filter((plan) => plan.active && plan.date <= d(14)).map((plan) => [
    plan.name, (plan.date < today ? "巡检计划逾期" : plan.date <= d(1) ? "提醒执行" : plan.date <= d(7) ? "提醒排期" : "近期计划") + " · " + plan.date,
    url("plans"), "orange",
  ]);
  const devices = db.sites.flatMap((site) => site.equipment.filter((device) => device.warranty && device.warranty >= d(-30) && device.warranty <= d(30)).map((device) =>
    [site.name, (device.warranty < today ? "质保已到期" : "质保即将到期") + " · " + device.warranty, url("site", { id: site.id }), "blue"]));
  const stock = stockAlerts().map((sku) => [sku.model, "现存库存低于下限", url("warehouse", { tab: "stock" }), "red", "库存"]);
  return [...late, ...stock, ...plans, ...devices];
}
function reminderRows(max) {
  const entries = reminders().filter((entry) => !phonePage || phoneRoutes.has(entry[2].slice(2).split("?")[0]));
  return entries.slice(0, max).map(([label, description, href, tone, badge]) =>
    '<div class="line-item"><div>' + link(label, href) + "<p>" + e(description) + "</p></div>" +
    pill(badge || (tone === "red" ? "逾期" : tone === "orange" ? "巡检" : "质保"), tone) + "</div>"
  ).join("") || empty("当前没有提醒");
}
function documentSource() {
  return window.rixunPrd
    ? "data:text/markdown;charset=utf-8," + encodeURIComponent(window.rixunPrd[language])
    : locales[language].document;
}
async function showDocument() {
  const article = document.getElementById("document");
  const menu = document.getElementById("doc-menu");
  try {
    const source = window.rixunPrd?.[language];
    const response = source ? null : await fetch(documentSource());
    if (response && !response.ok) throw new Error();
    const markdown = source || await response.text();
    if (!article.isConnected) return;
    article.innerHTML = window.marked.parse(markdown);
    for (const table of article.querySelectorAll("table")) {
      const wrapper = document.createElement("div"); wrapper.className = "table-wrap";
      table.replaceWith(wrapper); wrapper.append(table);
    }
    for (const section of article.querySelectorAll("h2")) {
      const item = document.createElement("a");
      item.href = "#/prd"; item.textContent = section.textContent;
      item.addEventListener("click", (event) => { event.preventDefault(); section.scrollIntoView({ block: "start" }); });
      menu.append(item);
    }
  } catch { article.innerHTML = '<p>文档加载失败。<a href="' + documentSource() + '" download>下载 Markdown</a></p>'; }
}
