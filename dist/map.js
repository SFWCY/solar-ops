"use strict";

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const deltaLat = (b.lat - a.lat) * rad;
  const deltaLng = (b.lng - a.lng) * rad;
  const h = Math.sin(deltaLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(deltaLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function nearbyOrigin(params) {
  const anchor = getSite(params.near);
  if (coordinates(anchor)) return anchor;
  if (params.lat && params.lng) {
    const lat = Number(params.lat), lng = Number(params.lng);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { name: "当前位置", lat, lng };
  }
  return null;
}
function mapItems(params) {
  const build = params.mode === "build", service = params.mode === "service";
  if (build || service) {
    const projects = new Map(db.construction.map((item) => [item.siteId, item]));
    return db.sites.filter((site) => coordinates(site) && (build ? projects.has(site.id) : site.state !== "待移交")).map((site) => ({
      site, tasks: [], distance: null, project: projects.get(site.id), shade: build ?
        buildStages[projects.get(site.id).stage].color : serviceInfo(site).shade,
    })).filter((item) => build ? !params.phase || String(item.project.stage) === params.phase : !params.term || item.shade === params.term);
  }
  const origin = nearbyOrigin(params);
  const permittedDays = ["0", "7", "30"].includes(params.when) ? Number(params.when) : 30;
  const radius = [5, 10, 30].includes(Number(params.radius)) ? Number(params.radius) : 10;
  const grouped = new Map();
  for (const ticket of db.tickets) {
    if (!isOpen(ticket)) continue;
    if ((params.mode === "tasks" || params.k || origin) && (!ticket.due || ticket.due > d(permittedDays))) continue;
    if (params.k === "inspect" && !["定期巡检", "专项检查", "组件清洗"].includes(ticket.type)) continue;
    if (params.k === "repair" && !["故障维修", "设备更换"].includes(ticket.type)) continue;
    if (!grouped.has(ticket.siteId)) grouped.set(ticket.siteId, []);
    grouped.get(ticket.siteId).push(ticket);
  }
  const items = db.sites.filter((site) => coordinates(site)).map((site) => ({
    site, tasks: grouped.get(site.id) || [], distance: origin ? distanceKm(origin, site) : null,
  })).filter((item) => ((!params.k && params.mode !== "tasks" && !origin) || item.tasks.length) &&
    (item.distance === null || item.distance <= radius));
  if (origin) items.sort((a, b) => a.distance - b.distance);
  return items;
}
function mapTone(tasks) {
  if (tasks.some((item) => ["故障维修", "设备更换"].includes(item.type))) return "red";
  return tasks.length ? "orange" : "green";
}
function initMap(preview, params) {
  const node = document.getElementById("map");
  if (!window.L || !node) {
    if (node) node.textContent = "地图组件暂不可用，可在站点详情打开 Google 导航。";
    return;
  }
  const L = window.L;
  const map = L.map(node, { scrollWheelZoom: !preview, zoomControl: !preview, maxZoom: 18 });
  mapInstance = map;
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 18, referrerPolicy: "strict-origin-when-cross-origin",
  }).addTo(map);
  const items = mapItems(params);
  const origin = ["build", "service"].includes(params.mode) ? null : nearbyOrigin(params);
  const focus = getSite(params.focus);
  if (coordinates(focus)) map.setView([focus.lat, focus.lng], 13);
  else if (origin) map.setView([origin.lat, origin.lng], 11);
  else if (items.length) {
    const bounds = L.latLngBounds(items.map(({ site }) => [site.lat, site.lng]));
    map.fitBounds(bounds, { padding: [28, 24], maxZoom: preview ? 8 : 13 });
  } else map.setView([14.5, 100], 6);
  if (origin) L.circle([origin.lat, origin.lng], {
    radius: ([5, 10, 30].includes(Number(params.radius)) ? Number(params.radius) : 10) * 1000,
    color: "#2362c0", weight: 1, fillOpacity: .07,
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const plot = () => {
    layer.clearLayers();
    const clusters = new Map();
    const zoom = map.getZoom();
    const grid = zoom >= 17 ? 1 : (preview ? 39 : 49);
    const bounds = map.getBounds().pad(.2);
    for (const item of items) {
      const { site } = item;
      if (!bounds.contains([site.lat, site.lng])) continue;
      const point = map.project([site.lat, site.lng], zoom);
      const key = Math.floor(point.x / grid) + ":" + Math.floor(point.y / grid);
      if (!clusters.has(key)) clusters.set(key, []);
      clusters.get(key).push(item);
    }
    for (const cell of clusters.values()) {
      const many = cell.length > 1;
      const tones = cell.flatMap((item) => item.tasks);
      const modeTone = cell[0].shade ? (cell.every((entry) => entry.shade === cell[0].shade) ? cell[0].shade : "mixed") : mapTone(tones);
      const size = many ? 34 : 23;
      const lat = cell.reduce((sum, item) => sum + item.site.lat, 0) / cell.length;
      const lng = cell.reduce((sum, item) => sum + item.site.lng, 0) / cell.length;
      const first = cell[0].site;
      const marker = L.marker([lat, lng], {
        icon: L.divIcon({ className: "map-pin " + modeTone, html: many ? String(cell.length) : "", iconSize: [size, size] }),
        title: many ? cell.length + " 个站点，点击聚焦" : first.name, alt: first.name,
      }).addTo(layer);
      if (many && zoom < 18) marker.on("click", () => map.setView([lat, lng], Math.min(18, zoom + 2)));
      else marker.bindPopup(cell.slice(0, 8).map(({ site, project }) =>
        '<div style="margin:6px 0"><strong>' + e(site.name) + '</strong><br>' +
        (preview ? link("地图查看", url("map", { focus: site.id })) : (params.mode === "build" ? link("施工详情", buildUrl(project.siteId)) : link("站点详情", url("site", { id: site.id })))) + " · " +
        link("附近待办", url("map", { mode: "tasks", near: site.id })) +
        (params.mode === "service" ? "<div>" + serviceSummary(site) + "</div>" : "") + "</div>"
      ).join(""));
    }
  };
  map.on("moveend", plot);
  map.on("popupopen", drawIcons);
  plot();
}
