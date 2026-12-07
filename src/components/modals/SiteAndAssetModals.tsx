import React, { useEffect, useState } from "react";
import { Download, LocateFixed } from "lucide-react";
import { d, siteTypes, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { downloadSiteTemplate, parseSiteImportFile } from "@/lib/excel";
import { useRouter } from "@/router/hash-router";
import { nextId, useOps, useStaffOptions } from "@/store/ops-store";
import type { Site, SiteState } from "@/types/ops";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { SiteCombobox } from "@/components/ui/Combobox";
import { Dialog } from "@/components/ui/Dialog";
import { FieldLabel, Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

export const SiteFormModal: React.FC = () => {
  const { modal, closeModal, getSite, canonicalPersonId, saveChange, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "site-form";
  const site = open && modal.siteId ? getSite(modal.siteId) : undefined;

  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [type, setType] = useState<string>(siteTypes[0]);
  const [capacity, setCapacity] = useState("10");
  const [owner, setOwner] = useState("");
  const [state, setState] = useState<SiteState>("在管");
  const [date, setDate] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [lng, setLng] = useState("");
  const [lat, setLat] = useState("");
  const [access, setAccess] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(site?.name || "");
    setRegion(site?.region || "");
    setType(site?.type || siteTypes[0]);
    setCapacity(site ? String(site.capacity) : "");
    setOwner(canonicalPersonId(site?.owner));
    setState(site?.state || "在管");
    setDate(site?.date || "");
    setContact(site?.contact || "");
    setPhone(site?.phone || "");
    setAddress(site?.address || "");
    setLng(site?.lng != null ? String(site.lng) : "");
    setLat(site?.lat != null ? String(site.lat) : "");
    setAccess(site?.access || "");
    setError("");
  }, [open, site]);

  const locateCurrent = () => {
    if (!navigator.geolocation) {
      showToast("当前浏览器不支持定位。");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude.toFixed(6));
        setLng(coords.longitude.toFixed(6));
        showToast("已填写当前位置坐标");
      },
      () => showToast("无法获取当前位置。可以手动输入坐标或从站点发起附近查询。"),
      { timeout: 11000, maximumAge: 60000 }
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (Boolean(lat.trim()) !== Boolean(lng.trim())) {
      setError(t("经纬度需要同时填写。"));
      return;
    }
    if (!name.trim() || !region.trim()) {
      setError(t("请填写站点名称和区域。"));
      return;
    }
    try {
      const saved = saveChange((next) => {
        const record: Site = site
          ? next.sites.find((item) => item.id === site.id)!
          : {
              id: nextId(next.sites, "PV-", 0, 4),
              name: "",
              region: "",
              type: siteTypes[0],
              capacity: 0,
              lat: null,
              lng: null,
              owner: "",
              access: "",
              state: "在管",
              date: "",
              contact: "",
              phone: "",
              address: "",
              equipment: [],
            };
        Object.assign(record, {
          name: name.trim(),
          region: region.trim(),
          type,
          capacity: Number(capacity),
          owner,
          state,
          date,
          contact: contact.trim(),
          phone: phone.trim(),
          address: address.trim(),
          lat: lat.trim() ? Number(lat) : null,
          lng: lng.trim() ? Number(lng) : null,
          access: access.trim(),
        });
        if (!site) next.sites.unshift(record);
        return record;
      });
      closeModal();
      showToast("站点档案已保存");
      navigate("site", { id: saved.id });
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(site ? "编辑站点档案" : "新增站点")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("站点名称")} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={90} required />
          </FieldLabel>
          <FieldLabel label={t("区域 / 府")} required>
            <Input value={region} onChange={(e) => setRegion(e.target.value)} maxLength={40} required />
          </FieldLabel>
          <FieldLabel label={t("站点类型")}>
            <Select
              value={type}
              onValueChange={setType}
              triggerClassName="w-full"
              options={siteTypes.map((st) => ({ value: st, label: t(st) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("装机容量（kWp）")} required>
            <Input
              type="number"
              min="0"
              step="any"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("运维负责人")}>
            <Select
              value={owner}
              onValueChange={setOwner}
              triggerClassName="w-full"
              options={[
                { value: "", label: t("未分配") },
                ...staffOptions,
              ]}
            />
          </FieldLabel>
          <FieldLabel label={t("服务状态")}>
            <Select
              value={state}
              onValueChange={(v) => setState(v as SiteState)}
              triggerClassName="w-full"
              options={(site?.state === "待移交" ? ["待移交"] : ["在管", "暂停", "终止服务"]).map(
                (st) => ({ value: st, label: t(st) })
              )}
            />
          </FieldLabel>
          <FieldLabel label={t("安装日期")}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </FieldLabel>
          <FieldLabel label={t("联系人")}>
            <Input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={45} />
          </FieldLabel>
          <FieldLabel label={t("电话")}>
            <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} />
          </FieldLabel>
          <FieldLabel label={t("地址")}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={180} />
          </FieldLabel>
          <FieldLabel label={t("纬度")}>
            <Input
              type="number"
              min="-90"
              max="90"
              step="any"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
            />
          </FieldLabel>
          <FieldLabel label={t("经度")}>
            <Input
              type="number"
              min="-180"
              max="180"
              step="any"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
            />
          </FieldLabel>
          <div className="sm:col-span-2">
            <Button variant="secondary" size="sm" onClick={locateCurrent}>
              <LocateFixed className="h-3.5 w-3.5" />
              {t("采集当前位置")}
            </Button>
          </div>
          <FieldLabel label={t("到达说明")} className="sm:col-span-2">
            <Textarea value={access} onChange={(e) => setAccess(e.target.value)} maxLength={500} />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const SiteImportModal: React.FC = () => {
  const { db, modal, closeModal, saveChange, showToast } = useOps();
  const { t, fmt } = useI18n();
  const open = modal.type === "site-import";

  const [mode, setMode] = useState<"add" | "update">("add");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode("add");
      setFile(null);
      setError("");
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const entries = await parseSiteImportFile(file, mode, db, t);
      saveChange((next) => {
        if (mode === "add") {
          next.sites.unshift(...(entries as Site[]));
        } else {
          const siteMap = new Map(next.sites.map((item) => [item.id, item]));
          for (const entry of entries as { id: string; owner: string; cycle: number | null }[]) {
            const target = siteMap.get(entry.id);
            if (target && entry.owner) target.owner = entry.owner;
            if (entry.cycle) {
              next.plans
                .filter((p) => p.siteId === entry.id && p.active)
                .forEach((p) => {
                  p.cycle = entry.cycle!;
                });
            }
          }
        }
      });
      closeModal();
      showToast(t("已处理 {0} 条站点档案", fmt(entries.length)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("Excel 导入 / 批量更新")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs leading-relaxed text-slate-600">
          {t(
            "使用模板填写。入库前校验整张表，有一行错误就保留全部原记录。批量更新按编号匹配，可更新站点负责人及其启用计划的周期天数。"
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => downloadSiteTemplate("add")}>
            <Download className="h-3.5 w-3.5" />
            {t("下载新增模板")}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => downloadSiteTemplate("update")}>
            <Download className="h-3.5 w-3.5" />
            {t("下载更新模板")}
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("导入方式")}>
            <Select
              value={mode}
              onValueChange={(v) => setMode(v as "add" | "update")}
              triggerClassName="w-full"
              options={[
                { value: "add", label: t("新增站点") },
                { value: "update", label: t("按编号批量更新") },
              ]}
            />
          </FieldLabel>
          <FieldLabel label={t("选择工作簿")} required>
            <Input
              type="file"
              accept=".xlsx,.xls"
              required
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="h-auto py-1.5"
            />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const EquipmentModal: React.FC = () => {
  const { db, modal, closeModal, getSite, saveChange, showToast } = useOps();
  const { t } = useI18n();

  const open = modal.type === "equipment";
  const site = open ? getSite(modal.siteId) : undefined;
  const index = open && modal.index !== undefined ? modal.index : -1;
  const replacement = open ? Boolean(modal.replacement) : false;
  const device = site && index >= 0 ? site.equipment[index] : undefined;

  const [model, setModel] = useState("");
  const [serial, setSerial] = useState("");
  const [warranty, setWarranty] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    const fill = replacement ? undefined : device;
    setModel(fill?.model || "");
    setSerial(fill?.serial || "");
    setWarranty(fill?.warranty || "");
    setTicketId("");
    setDate(today);
    setNotes("");
    setError("");
  }, [open, replacement, device]);

  if (!open || !site) return null;

  const siteTickets = db.tickets.filter((item) => item.siteId === site.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!model.trim() || !serial.trim()) {
      setError(t("请输入设备型号和序列号。"));
      return;
    }
    if (replacement && serial.trim() === device?.serial) {
      setError(t("新设备序列号需要与原设备不同。"));
      return;
    }
    if (
      db.sites.some((item) =>
        item.equipment.some(
          (rec, offset) =>
            rec.serial.toLowerCase() === serial.trim().toLowerCase() &&
            (item.id !== site.id || offset !== index)
        )
      )
    ) {
      setError(t("设备序列号已登记。"));
      return;
    }

    try {
      saveChange((next) => {
        const target = next.sites.find((item) => item.id === site.id)!;
        const record = { model: model.trim(), serial: serial.trim(), warranty };
        if (replacement && device) {
          next.replacements.unshift({
            ...record,
            id: nextId(next.replacements, "RP-"),
            siteId: site.id,
            oldSerial: device.serial,
            notes: notes.trim(),
            date,
            ticketId,
          });
        }
        if (device) target.equipment[index] = record;
        else target.equipment.push(record);
      });
      closeModal();
      showToast(replacement ? "设备更换已归档" : "设备档案已保存");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(replacement ? "登记设备更换" : device ? "编辑设备档案" : "登记设备")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("设备型号")} required>
            <Input value={model} onChange={(e) => setModel(e.target.value)} maxLength={80} required />
          </FieldLabel>
          <FieldLabel label={t("设备序列号")} required>
            <Input value={serial} onChange={(e) => setSerial(e.target.value)} maxLength={80} required />
          </FieldLabel>
          <FieldLabel label={t("质保到期")}>
            <Input type="date" value={warranty} onChange={(e) => setWarranty(e.target.value)} />
          </FieldLabel>
          {replacement && (
            <>
              <FieldLabel label={t("关联工单（可留空）")}>
                <Select
                  value={ticketId}
                  onValueChange={setTicketId}
                  triggerClassName="w-full"
                  options={[
                    { value: "", label: t("不关联") },
                    ...siteTickets.map((item) => ({
                      value: item.id,
                      label: `${item.id} · ${t(item.title)}`,
                    })),
                  ]}
                />
              </FieldLabel>
              <FieldLabel label={t("更换日期")} required>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </FieldLabel>
              <FieldLabel label={t("更换原因")} required className="sm:col-span-2">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} required />
              </FieldLabel>
            </>
          )}
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const PartModal: React.FC = () => {
  const { db, modal, closeModal, getSite, getTicket, tech, saveChange, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();
  const open = modal.type === "part";

  const [siteId, setSiteId] = useState("");
  const [ticketId, setTicketId] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState("个");
  const [date, setDate] = useState(today);
  const [actor, setActor] = useState(tech);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSiteId("");
    setTicketId("");
    setName("");
    setAmount("1");
    setUnit("个");
    setDate(today);
    setActor(tech);
    setNotes("");
    setError("");
  }, [open, tech]);

  const siteTickets = db.tickets.filter((item) => item.siteId === siteId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const site = getSite(siteId);
    if (!site) {
      setError(t("请选择有效的站点编号，可从输入建议中选择。"));
      return;
    }
    if (!name.trim() || !unit.trim()) {
      setError(t("请填写备件名称和单位。"));
      return;
    }
    if (ticketId && getTicket(ticketId)?.siteId !== site.id) {
      setError(t("关联工单必须属于该站点。"));
      return;
    }
    try {
      saveChange((next) => {
        next.parts.unshift({
          id: nextId(next.parts, "PT-"),
          siteId: site.id,
          ticketId,
          name: name.trim(),
          amount: Number(amount),
          unit: unit.trim(),
          date,
          actor,
          notes: notes.trim(),
        });
      });
      closeModal();
      showToast("备件消耗已保存");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("登记备件消耗")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("站点")} required className="sm:col-span-2">
            <SiteCombobox
              sites={db.sites}
              value={siteId}
              onChange={(nextIdVal) => {
                setSiteId(nextIdVal);
                setTicketId("");
              }}
            />
          </FieldLabel>
          <FieldLabel label={t("关联工单")}>
            <Select
              value={ticketId}
              onValueChange={setTicketId}
              triggerClassName="w-full"
              options={[
                { value: "", label: t("不关联") },
                ...siteTickets.map((item) => ({
                  value: item.id,
                  label: `${item.id} · ${t(item.title)}`,
                })),
              ]}
            />
          </FieldLabel>
          <FieldLabel label={t("备件名称")} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </FieldLabel>
          <FieldLabel label={t("消耗数量")} required>
            <Input
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("单位")} required>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={12} required />
          </FieldLabel>
          <FieldLabel label={t("消耗日期")} required>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("经手人")} required>
            <Select
              value={actor}
              onValueChange={setActor}
              triggerClassName="w-full"
              options={staffOptions}
            />
          </FieldLabel>
          <FieldLabel label={t("说明")} className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const PlanModal: React.FC = () => {
  const { db, modal, closeModal, getPlan, getSite, canonicalPersonId, saveChange, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();
  const open = modal.type === "plan";
  const plan = open && modal.planId ? getPlan(modal.planId) : undefined;

  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState("");
  const [template, setTemplate] = useState(db.templates[0]?.id || "TP-01");
  const [mode, setMode] = useState("固定周期");
  const [cycle, setCycle] = useState("90");
  const [date, setDate] = useState(d(7));
  const [owner, setOwner] = useState("");
  const [active, setActive] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(plan?.name || "");
    setSiteId(plan?.siteId || "");
    setTemplate(plan?.template || db.templates[0]?.id || "TP-01");
    setMode(plan?.mode || "固定周期");
    setCycle(String(plan?.cycle || 90));
    setDate(plan?.date || d(7));
    setOwner(canonicalPersonId(plan?.owner));
    setActive(plan?.active !== false);
    setError("");
  }, [open, plan, db.templates]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const site = getSite(siteId);
    if (!site) {
      setError(t("请选择有效的站点编号，可从输入建议中选择。"));
      return;
    }
    if (!name.trim()) {
      setError(t("请输入计划名称。"));
      return;
    }
    if (
      plan &&
      (date !== plan.date || site.id !== plan.siteId) &&
      db.tickets.some(
        (tk) =>
          tk.planId === plan.id &&
          tk.occurrence === plan.date &&
          !["done", "cancelled"].includes(tk.status)
      )
    ) {
      setError(t("本期已生成未结工单。请先结案，再修改站点或下次应做日期。"));
      return;
    }
    try {
      saveChange((next) => {
        const record = plan
          ? next.plans.find((item) => item.id === plan.id)!
          : {
              id: nextId(next.plans, "PL-"),
              siteId: site.id,
              name: "",
              cycle: 90,
              mode: "固定周期",
              date,
              owner: "",
              template,
              active: true,
            };
        Object.assign(record, {
          name: name.trim(),
          siteId: site.id,
          template,
          mode,
          cycle: Number(cycle),
          date,
          owner,
          active,
        });
        if (!plan) next.plans.unshift(record);
      });
      closeModal();
      showToast("巡检计划已保存");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(plan ? "编辑巡检计划" : "新建巡检计划")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("计划名称")} required className="sm:col-span-2">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </FieldLabel>
          <FieldLabel label={t("关联站点")} required className="sm:col-span-2">
            <SiteCombobox sites={db.sites} value={siteId} onChange={setSiteId} />
          </FieldLabel>
          <FieldLabel label={t("标准模板")}>
            <Select
              value={template}
              onValueChange={setTemplate}
              triggerClassName="w-full"
              options={db.templates.map((tp) => ({ value: tp.id, label: t(tp.name) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("周期方式")}>
            <Select
              value={mode}
              onValueChange={setMode}
              triggerClassName="w-full"
              options={["固定周期", "滚动周期"].map((m) => ({ value: m, label: t(m) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("间隔天数")} required>
            <Input
              type="number"
              min="1"
              max="730"
              step="1"
              value={cycle}
              onChange={(e) => setCycle(e.target.value)}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("下次应做日期")} required>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("默认执行人")} className="sm:col-span-2">
            <Select
              value={owner}
              onValueChange={setOwner}
              triggerClassName="w-full"
              options={[
                { value: "", label: t("生成待派工单") },
                ...staffOptions,
              ]}
            />
          </FieldLabel>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
          <Checkbox checked={active} onCheckedChange={setActive} />
          <span>{t("启用计划")}</span>
        </label>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const TemplateModal: React.FC = () => {
  const { db, modal, closeModal, saveChange, showToast } = useOps();
  const { t } = useI18n();
  const open = modal.type === "template";
  const template = open && modal.templateId ? db.templates.find((tp) => tp.id === modal.templateId) : undefined;

  const [name, setName] = useState("");
  const [type, setType] = useState("定期巡检");
  const [itemsText, setItemsText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setName(template?.name || "");
    setType(template?.type || "定期巡检");
    setItemsText(template?.items.join("\n") || "");
    setError("");
  }, [open, template]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const items = itemsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!name.trim() || !items.length || items.length > 20) {
      setError(t("请填写名称和 1 至 20 项检查内容。"));
      return;
    }
    try {
      saveChange((next) => {
        const record = template
          ? next.templates.find((item) => item.id === template.id)!
          : { id: nextId(next.templates, "TP-"), name: "", type: "定期巡检", items: [] };
        Object.assign(record, { name: name.trim(), type, items });
        if (!template) next.templates.unshift(record);
      });
      closeModal();
      showToast("巡检模板已保存");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(template ? "编辑巡检模板" : "新建巡检模板")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("模板名称")} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </FieldLabel>
          <FieldLabel label={t("任务类型")}>
            <Select
              value={type}
              onValueChange={setType}
              triggerClassName="w-full"
              options={["定期巡检", "组件清洗", "专项检查"].map((tp) => ({ value: tp, label: t(tp) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("检查项（每行一项）")} required className="sm:col-span-2">
            <Textarea
              value={itemsText}
              onChange={(e) => setItemsText(e.target.value)}
              maxLength={1800}
              required
              className="min-h-[120px]"
            />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};
