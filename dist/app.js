"use strict";

const accountName = document.querySelector('meta[name="solar-account"]')?.content;
const storageKey = accountName ? "rixun-demo-v1:" + accountName : "rixun-demo-v1";
const standalone = Boolean(window.rixunPrd);
const phonePage = document.body.hasAttribute("data-phone") ||
  (standalone && new URLSearchParams(location.search).get("view") === "mobile");
const desktopEntry = standalone ? location.pathname : "./";
const mobileEntry = standalone ? desktopEntry + "?view=mobile" : accountName ? "mobile" : "mobile.html";
const desktopReturnKey = "rixun-desktop-return";
const phoneRoutes = new Set(["field", "tickets", "ticket", "map", "sites", "site", "build", "buildjob"]);
let db;
try { db = migrateLifecycle(JSON.parse(localStorage.getItem(storageKey)) || seedData()); }
catch { db = migrateLifecycle(seedData()); }
let draftMemory = {};
let mapInstance;
let toastTimer;
let reportMonth = today.slice(0, 7);
let reportSite = "";
let bulkSelection = new Set();
let currentForm;
let tech = "阿南";
try { tech = localStorage.getItem("rixun-tech") || tech; } catch {}
const main = document.getElementById("main");
const dialog = document.getElementById("dialog");
const isOpen = (ticket) => !["done", "cancelled"].includes(ticket.status);
const isOverdue = (ticket) => isOpen(ticket) && !!ticket.due && ticket.due < today;
const fmt = (value) => Intl.NumberFormat(language).format(value);
const getSite = (id) => db.sites.find((item) => item.id === id);
const getTicket = (id) => db.tickets.find((item) => item.id === id);
const getPlan = (id) => db.plans.find((item) => item.id === id);
const e = (value) => String(value ?? "").replace(/[&<>"']/g, (letter) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[letter]
));
const icon = (name) => '<i data-lucide="' + e(name) + '" aria-hidden="true"></i>';
const drawIcons = () => window.lucide?.createIcons();
const pill = (label, tone = "slate") => '<span class="pill ' + tone + '">' + e(label) + "</span>";
const status = (ticket) => pill(statusLabels[ticket.status], statusColors[ticket.status]);
const priorityTag = (ticket) => pill(ticket.priority, { 紧急: "red", 高: "orange" }[ticket.priority]);
const empty = (message = "没有匹配的记录") => '<p class="empty">' + e(message) + "</p>";
const btn = (label, action, { id = "", type = "", symbol = "", value = "", extra = "" } = {}) =>
  '<button type="button" class="btn ' + type + '" data-action="' + e(action) + '" data-id="' + e(id) +
  '" data-value="' + e(value) + '" ' + extra + ">" + (symbol ? icon(symbol) : "") + e(label) + "</button>";
function url(page, values = {}) {
  const params = new URLSearchParams(values);
  return "#/" + page + (params.size ? "?" + params : "");
}
function desktopReturn() {
  try {
    const target = sessionStorage.getItem(desktopReturnKey);
    if (target?.startsWith("#/") && Object.hasOwn(views, target.slice(2).split("?")[0])) return desktopEntry + target;
  } catch {}
  return desktopEntry + url("overview");
}
const link = (label, href, css = "", symbol = "") =>
  '<a class="' + css + '" href="' + e(href) + '">' + (symbol ? icon(symbol) : "") + e(label) + "</a>";
const siteLink = (site, css = "") => link(site.name, url("site", { id: site.id }), css);
const ticketLink = (ticket, css = "") => link(ticket.title, url("ticket", { id: ticket.id }), css);
const opt = (label, value = label, selected = "") =>
  '<option value="' + e(value) + '"' + (String(selected) === String(value) ? " selected" : "") + ">" + e(label) + "</option>";
const options = (values, selected) => values.map((value) => opt(value, value, selected)).join("");
const owners = (selected, first = "请选择") => opt(first, "", selected) + options(people, selected);
const search = (name, value, prompt) =>
  '<label class="search" aria-label="' + e(prompt) + '">' + icon("search") + '<input type="search" name="' + name +
  '" value="' + e(value) + '" placeholder="' + e(prompt) + '"></label>';
const filter = (name, label, content) => '<select name="' + name + '" aria-label="' + e(label) + '">' + content + '</select>';
const field = (label, control, full = false) => '<label class="field' + (full ? ' full' : '') + '"><span>' + e(label) + "</span>" + control + "</label>";
const input = (name, value = "", extra = "") => '<input name="' + name + '" value="' + e(value) + '" ' + extra + '>';
const select = (name, content, extra = "") => '<select name="' + name + '" ' + extra + '>' + content + "</select>";
const area = (name, value = "", extra = "") => '<textarea name="' + name + '" ' + extra + '>' + e(value) + "</textarea>";
const title = (heading, sub = "", actions = "") =>
  '<div class="page-head"><div><h1>' + e(heading) + "</h1>" + (sub ? "<p>" + e(sub) + "</p>" : "") +
  '</div><div class="actions">' + actions + "</div></div>";
const panel = (heading, body, actions = "", full = false) =>
  '<section class="panel"><div class="panel-head"><h2>' + e(heading) + '</h2><div class="actions">' + actions +
  '</div></div>' + (full ? body : '<div class="panel-inner">' + body + '</div>') + '</section>';
const rows = (columns, entries, message) => entries.length
  ? '<div class="table-wrap"><table><thead><tr>' + columns.map((column) => '<th scope="col">' + column + '</th>').join("") +
    '</tr></thead><tbody>' + entries.map((row) => "<tr>" + row.map((cell) => "<td>" + cell + "</td>").join("") + "</tr>").join("") +
    "</tbody></table></div>"
  : empty(message);
const details = (entries) => '<dl class="detail">' + entries.map(([key, value]) =>
  "<div><dt>" + e(key) + "</dt><dd>" + (value || "—") + "</dd></div>"
).join("") + "</dl>";
const timeline = (entries) => entries.map(({ label, at }) =>
  '<div class="line-item"><div>' + e(label) + '</div><span class="sub num">' + e(at.slice(0, 10)) + "</span></div>"
).join("") || empty("暂无记录");
const callout = (message, tone = "") => '<div class="callout ' + tone + '">' + message + "</div>";
const coordinates = (site) => site && Number.isFinite(site.lat) && Number.isFinite(site.lng);
function navLink(site, compact = false) {
  if (!coordinates(site)) return '<span class="sub">待补坐标</span>';
  const target = new URL("https://www.google.com/maps/dir/");
  target.search = new URLSearchParams({ api: "1", destination: site.lat + "," + site.lng, travelmode: "driving", dir_action: "navigate" });
  return '<a class="btn ' + (compact ? "" : "primary") + '" target="_blank" rel="noopener" href="' + e(target.href) + '">' +
    icon("navigation") + "Google 导航</a>";
}
function route() {
  const [page, query] = location.hash.startsWith("#/") ? location.hash.slice(2).split("?") : [];
  const fallback = phonePage ? "field" : "overview";
  return { page: page || fallback, params: Object.fromEntries(new URLSearchParams(query)) };
}
function setQuery(values) {
  const current = route();
  const params = { ...current.params, ...values };
  if (current.page === "map" && values.mode && values.mode !== current.params.mode) {
    for (const key of ["k", "near", "lat", "lng", "radius", "when", "phase", "term", "focus"]) delete params[key];
  }
  for (const [key, value] of Object.entries(params)) { if (!value) delete params[key]; }
  history.replaceState(null, "", url(current.page, params));
  render(false);
}
function toast(message) {
  const target = document.getElementById("toast");
  target.textContent = tr(message);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { target.textContent = ""; }, 3800);
}
function saveChange(change) {
  let next = structuredClone(db);
  try {
    const latest = localStorage.getItem(storageKey);
    if (latest) next = migrateLifecycle(JSON.parse(latest));
  } catch {}
  const result = change(next);
  try { localStorage.setItem(storageKey, JSON.stringify(next)); }
  catch { throw Error("浏览器存储空间不足或写入受限。请减少照片数量后重试。"); }
  db = next;
  return result;
}
function nextId(records, prefix, floor = 0, width = 2) {
  const max = records.reduce((best, item) => {
    if (!item.id.startsWith(prefix)) return best;
    const suffix = item.id.slice(prefix.length);
    return /^\d+$/.test(suffix) && suffix.length <= 12 ? Math.max(best, Number(suffix)) : best;
  }, floor);
  return prefix + String(max + 1).padStart(width, "0");
}
function log(ticket, label) {
  (ticket.log ??= []).unshift({ label, at: now() });
}
const navGroups = [
  ["运营", [["overview", "layout-grid", "运营总览"], ["sites", "solar-panel", "站点档案"], ["tickets", "clipboard-list", "工单管理"], ["plans", "repeat-2", "巡检计划"]]],
  ["建设交付", [["build", "hard-hat", "勘查与施工"], ["warehouse", "warehouse", "仓库管理"]]],
  ["现场", [["map", "map", "运维地图"], ["dispatch", "calendar-days", "人员调度"]]],
  ["记录与分析", [["assets", "shield-check", "质保与备件"], ["reports", "chart-no-axes-combined", "运维报告"]]],
];
const fieldNav = ["field", "smartphone", "移动工作台"];
const allNav = [...navGroups.flatMap((group) => group[1]), fieldNav, ["prd", "file-text", "产品需求文档"]];
const currentNav = (page) => ({ site: "sites", ticket: "tickets", buildjob: "build" }[page] || page);
function navItem([id, symbol, label], active, short = label, href = url(id)) {
  const attributes = id === active ? ' aria-current="page"' : "";
  return '<a href="' + href + '" class="nav-link' + (id === active ? " active" : "") + '"' +
    attributes + ">" + icon(symbol) + e(short) + "</a>";
}
function bottomLinks(active, mobile = false) {
  const labels = { field: "现场", tickets: "工单", map: "地图", sites: "站点" };
  return Object.entries(labels).map(([id, label]) => {
    const filters = mobile && id === "tickets" ? { owner: tech } : {};
    return navItem(allNav.find(([key]) => key === id), active, label, id === "field" && !mobile ? mobileEntry : url(id, filters));
  }).join("") + '<button type="button" data-action="menu"' + (!(active in labels) ? ' class="active"' : '') +
    '>' + icon("menu") + "更多</button>";
}
function signOut() {
  return accountName ? btn("退出登录", "logout", { symbol: "log-out", type: "account-logout" }) : "";
}
function viewSwitch() {
  return phonePage
    ? link("电脑版", desktopReturn(), "btn view-switch", "monitor")
    : link("移动版", mobileEntry, "btn view-switch", "smartphone");
}
function phoneLayout(page, content) {
  const active = currentNav(page);
  const heading = active === "field" ? "日巡现场" : allNav.find(([id]) => id === active)?.[2];
  const back = page !== active
    ? '<a class="phone-app-icon" href="' + url(active, active === "tickets" ? { owner: tech } : {}) +
      '" aria-label="返回">' + icon("arrow-left") + '</a>'
    : '<a class="phone-app-icon" href="#/field" aria-label="移动工作台">' + icon("sun") + '</a>';
  return '<div class="phone-device"><header class="phone-header"><div class="phone-brand">' + back + '<strong>' + e(heading) +
    '</strong></div>' + viewSwitch() + '</header><div class="phone-scroll">' + content +
    '</div><nav class="phone-nav" aria-label="移动导航">' + bottomLinks(active, true) + '</nav></div>';
}
function layout(page) {
  const active = currentNav(page);
  const crumb = allNav.find(([id]) => id === active)?.[2] ?? "日巡";
  document.getElementById("sidebar").innerHTML =
    '<a class="brand" href="#/overview"><span class="logo">' + icon("sun") +
    '</span><span><b>日巡</b><small>光伏运维管理</small></span></a>' +
    navGroups.map(([label, items]) => '<nav class="nav-group" aria-label="' + label + '"><span class="nav-heading">' + label +
      "</span>" + items.map((item) => navItem(item, active)).join("") + "</nav>").join("") +
    '<div class="sidebar-end">' + navItem(allNav.at(-1), active) +
    '<button class="demo" type="button" data-action="demo-info"><span></span>演示数据</button></div>';
  document.getElementById("topbar").innerHTML =
    '<div class="breadcrumb">' + icon("panels-top-left") + '<span>泰国项目</span>' + icon("chevron-right") + '<strong>' +
    crumb + '</strong></div><div class="top-actions">' +
    '<button class="global-trigger" type="button" aria-label="搜索站点或工单" data-action="global-search">' +
    icon("search") + '<span>搜索站点或工单</span><kbd data-native>' +
    (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K') + '</kbd></button>' +
    languagePicker() + viewSwitch() +
    '<button class="icon-button" type="button" aria-label="提醒" data-action="alerts">' + icon("bell") +
    (reminders().length ? '<span class="dot"></span>' : '') + '</button>' +
    (accountName ? '<button type="button" class="user-chip" data-action="account" aria-label="账号">' +
      '<span class="avatar" data-native>' + e(accountName.slice(0, 1).toUpperCase()) + '</span>' +
      '<span data-native>' + e(accountName) + '</span>' + icon("chevron-down") + '</button>' : '') + '</div>';
  document.getElementById("bottom-nav").innerHTML = bottomLinks(active);
}
function render(moveFocus = true) {
  if (mapInstance) { mapInstance.remove(); mapInstance = undefined; }
  let { page, params } = route();
  if (!phonePage && (page === "field" || (params.mobile === "1" && phoneRoutes.has(page)))) {
    delete params.mobile;
    location.replace(mobileEntry + url(page, params));
    return;
  }
  if (phonePage && !phoneRoutes.has(page)) page = "field";
  if (!Object.hasOwn(views, page)) page = "overview";
  const scrollTop = moveFocus ? 0 : main.querySelector(".phone-scroll")?.scrollTop || 0;
  document.body.toggleAttribute("data-phone", phonePage);
  if (page === "plans") { try { generatePlans(false); } catch {} }
  if (!phonePage) {
    try { sessionStorage.setItem(desktopReturnKey, url(page, params)); } catch {}
    layout(page);
  }
  const content = views[page](params);
  main.innerHTML = phonePage ? phoneLayout(page, content) : content;
  if (scrollTop && phonePage) main.querySelector(".phone-scroll").scrollTop = scrollTop;
  drawIcons();
  if (page === "overview") initMap(true, {});
  if (page === "map") initMap(false, params);
  if (page === "prd") showDocument();
  if (moveFocus) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}
function showDialog(heading, body, onSubmit, afterOpen, submitLabel = "保存") {
  currentForm = onSubmit;
  dialog.classList.remove("search-dialog");
  dialog.innerHTML = '<div class="dialog-head"><h2 id="dialog-title">' + e(heading) +
    '</h2><button class="icon-button" type="button" data-action="close" aria-label="关闭">' + icon("x") +
    '</button></div><div class="dialog-body">' + (onSubmit
    ? '<form id="editor"><div class="form-grid">' + body + '</div><p class="form-error" role="alert"></p>' +
      '<div class="dialog-foot">' + btn("取消", "close") + '<button class="btn primary" type="submit">' +
      e(submitLabel) + '</button></div></form>'
    : body) + "</div>";
  if (!dialog.open) dialog.showModal();
  if (afterOpen) afterOpen(dialog);
  drawIcons();
}
function openGlobalSearch() {
  const normalize = (value) => String(value ?? "").trim().toLocaleLowerCase(language);
  const indexEntry = (type, id, name, description, fields) => ({
    type, id, name, description,
    titleKey: normalize(tr(name)),
    keys: [id, name, description, ...fields].flatMap((value) => [normalize(value), normalize(tr(value))]),
  });
  const sites = db.sites.map((site) => indexEntry("site", site.id, site.name, site.region,
    [site.contact, ...site.equipment.map((device) => device.serial)]));
  const tickets = db.tickets.map((ticket) => indexEntry("ticket", ticket.id, ticket.title,
    getSite(ticket.siteId)?.name, []));
  const entries = [...sites, ...tickets];

  showDialog("搜索站点或工单",
    '<label class="search global-input" aria-label="搜索站点或工单">' + icon("search") +
    '<input type="search" placeholder="输入站点名称、工单编号或设备序列号" autocomplete="off"></label>' +
    '<div class="global-results" aria-label="搜索结果"></div><p class="sr-only" role="status"></p>');
  dialog.classList.add("search-dialog");
  const query = dialog.querySelector('input[type="search"]');
  const results = dialog.querySelector(".global-results");
  const announcement = dialog.querySelector('[role="status"]');

  const update = () => {
    const words = normalize(query.value).split(/\s+/).filter(Boolean);
    if (!words.length) {
      results.innerHTML = '<div class="global-starters">' +
        link("站点档案", url("sites"), "btn", "solar-panel") + link("工单管理", url("tickets"), "btn", "clipboard-list") + '</div>';
      announcement.textContent = "";
      drawIcons();
      return;
    }
    const rank = (item) => item.id.toLowerCase() === words.join(" ") ? 0 :
      item.titleKey.startsWith(words.join(" ")) ? 1 : 2;
    const matches = entries.filter((item) => words.every((word) => item.keys.some((key) => key.includes(word))))
      .sort((a, b) => rank(a) - rank(b));
    results.innerHTML = matches.length ? matches.slice(0, 8).map((item) =>
      '<a href="' + url(item.type, { id: item.id }) + '" class="global-result">' +
      '<span class="queue-type">' + icon(item.type === "site" ? "solar-panel" : "clipboard-list") + '</span>' +
      '<span><strong>' + e(item.name) + '</strong><small>' + e(item.id) +
      (item.description ? ' · ' + e(item.description) : '') +
      '</small></span>' + icon("arrow-up-right") + '</a>').join("") : empty("没有找到匹配的站点或工单");
    announcement.textContent = tr("找到 " + fmt(matches.length) + " 条结果");
    drawIcons();
  };
  query.addEventListener("input", update);
  results.addEventListener("click", (event) => {
    if (event.target.closest("a")) dialog.close();
  });
  query.parentElement.parentElement.addEventListener("keydown", (event) => {
    const links = [...results.querySelectorAll("a")];
    const index = links.indexOf(document.activeElement);
    if (!links.length) return;
    if (event.key === "Enter" && document.activeElement === query && query.value.trim()) {
      event.preventDefault();
      links[0].click();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (event.key === "ArrowUp" && index < 0) return;
      event.preventDefault();
      const next = event.key === "ArrowDown" ? Math.min(index + 1, links.length - 1) : index - 1;
      (links[next] || query).focus();
    }
  });
  update();
  query.focus();
}

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !dialog.open) {
    event.preventDefault();
    openGlobalSearch();
  }
});
function formError(message) {
  const element = dialog.querySelector(".form-error");
  if (element) element.textContent = tr(message);
  else toast(message);
}
window.addEventListener("hashchange", () => {
  if (dialog.open) dialog.close();
  const { page, params } = route();
  if (page !== "tickets") bulkSelection.clear();
  const dispatch = page === "overview" && !phonePage ? main.querySelector("#dispatch-console") : null;
  if (dispatch) {
    const focus = dispatch.contains(document.activeElement) && document.activeElement.getAttribute("href");
    dispatch.innerHTML = overviewDispatch(params);
    drawIcons();
    if (focus) [...dispatch.querySelectorAll("a")].find((item) => item.getAttribute("href") === focus)?.focus({ preventScroll: true });
    try { sessionStorage.setItem(desktopReturnKey, url(page, params)); } catch {}
    return;
  }
  render();
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (form.id === "editor") {
    event.preventDefault();
    if (!currentForm) return;
    formError("");
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try { await currentForm(new FormData(form), form); }
    catch (error) { formError(error.message || "操作未完成，请重试。"); }
    finally { submit.disabled = false; }
  }
  if (form.matches("[data-filters]")) {
    event.preventDefault();
    setQuery({ ...Object.fromEntries(new FormData(form)), p: "" });
  }
});
document.addEventListener("change", (event) => {
  const element = event.target;
  if (element.name === "uiLanguage") { changeLanguage(element.value, dialog.contains(element)); return; }
  const form = element.closest("[data-filters]");
  if (form && !element.matches('input[type="search"]')) {
    setQuery({ ...Object.fromEntries(new FormData(form)), p: "" });
  }
  if (element.dataset.markTicket !== undefined) {
    if (element.checked) bulkSelection.add(element.dataset.markTicket); else bulkSelection.delete(element.dataset.markTicket);
    const batch = main.querySelector('[data-action="batch"]');
    if (batch) {
      batch.textContent = tr("批量派工（" + bulkSelection.size + "）");
      batch.disabled = bulkSelection.size === 0;
    }
  }
  if (element.name === "reportMonth") { reportMonth = element.value || today.slice(0, 7); render(false); }
  if (element.name === "reportSite") { reportSite = element.value; render(false); }
  if (element.name === "tech") {
    tech = element.value;
    try { localStorage.setItem("rixun-tech", tech); } catch {}
    render(false);
  }
});
let filterTimer;
document.addEventListener("input", (event) => {
  const element = event.target;
  const form = element.closest("[data-filters]");
  if (!form || !element.matches('input[type="search"]')) return;
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => {
    if (!element.isConnected) return;
    const value = element.value;
    setQuery({ ...Object.fromEntries(new FormData(form)), p: "" });
    const replacement = main.querySelector('[data-filters] input[type="search"]');
    if (replacement) { replacement.focus(); replacement.value = ""; replacement.value = value; }
  }, 320);
});
document.addEventListener("click", async (event) => {
  const control = event.target.closest("button[data-action]");
  if (!control) return;
  const { action, id, value } = control.dataset;
  if (control.closest(".inline-menu")) control.closest("details").open = false;
  try { await actions[action]?.(id, value, control); }
  catch (error) { toast(error.message || "操作未完成，请重试。"); }
});
window.addEventListener("online", resumeOfflineRecords);
window.addEventListener("offline", () => render(false));
window.addEventListener("storage", (event) => {
  if (event.key !== storageKey || !event.newValue || dialog.open) return;
  try { db = migrateLifecycle(JSON.parse(event.newValue)); render(false); } catch {}
});
if (!accountName && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
try { generatePlans(false); } catch {}
applyLanguage();
render();
if (db.tickets.some((ticket) => ticket.offline)) resumeOfflineRecords();
