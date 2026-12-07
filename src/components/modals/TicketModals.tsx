import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CalendarCog,
  Check,
  ClipboardPen,
  MapPin,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Undo2,
  UserRoundPlus,
  X,
  XCircle,
} from "lucide-react";
import { ticketTypes, today } from "@/data/seed";
import { useI18n } from "@/i18n";
import { googleNavUrl, isOverdueTicket } from "@/lib/geo";
import { buildHashUrl, useRouter } from "@/router/hash-router";
import { uploadCompressedPhoto, useOps, useStaffOptions } from "@/store/ops-store";
import type { Priority, Ticket, TicketStatus } from "@/types/ops";
import { Badge, PriorityBadge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { SiteCombobox } from "@/components/ui/Combobox";
import { Dialog } from "@/components/ui/Dialog";
import { Callout } from "@/components/ui/Feedback";
import { FieldLabel, Input, Textarea } from "@/components/ui/Input";
import { PhotoGallery } from "@/components/ui/PhotoGallery";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";

export const TicketDrawer: React.FC = () => {
  const { modal, closeModal, setModal, getTicket, getSite, resolvePersonName, transitionTicket, isAdmin, canRecordFieldWork } = useOps();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "ticket-drawer";
  const ticket = open ? getTicket(modal.ticketId) : undefined;
  const site = ticket ? getSite(ticket.siteId) : undefined;
  const nav = googleNavUrl(site);

  if (!open || !ticket) return null;

  const renderPrimaryAction = (tk: Ticket) => {
    if (!canRecordFieldWork) return null;
    if (tk.offline) return null;
    switch (tk.status) {
      case "new":
        return !isAdmin ? null : (
          <Button variant="primary" onClick={() => setModal({ type: "assign", ticketIds: [tk.id] })}>
            <UserRoundPlus className="h-4 w-4" />
            {t("安排派工")}
          </Button>
        );
      case "assigned":
        return (
          <Button variant="primary" onClick={() => transitionTicket(tk.id, "working")}>
            <Play className="h-4 w-4" />
            {t("开始处理")}
          </Button>
        );
      case "working":
        return (
          <Button variant="primary" onClick={() => setModal({ type: "work", ticketId: tk.id })}>
            <ClipboardPen className="h-4 w-4" />
            {t("填写现场记录")}
          </Button>
        );
      case "review":
        return !isAdmin ? null : (
          <Button variant="primary" onClick={() => setModal({ type: "review-ticket", ticketId: tk.id })}>
            <Check className="h-4 w-4" />
            {t("验收通过")}
          </Button>
        );
      case "paused":
        return (
          <Button
            variant="primary"
            onClick={() =>
              transitionTicket(tk.id, tk.resumeStatus || (tk.owner ? "assigned" : "new"))
            }
          >
            <Play className="h-4 w-4" />
            {t("恢复处理")}
          </Button>
        );
      default:
        return null;
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      subtitle={ticket.id}
      title={t(ticket.title)}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          {isOverdueTicket(ticket) && <Badge tone="rose">{t("已逾期")}</Badge>}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-[13px] leading-relaxed text-slate-700">
          {t(ticket.description)}
        </div>

        <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 p-3.5 text-[13px]">
          <div>
            <dt className="text-xs text-slate-500">{t("任务类型")}</dt>
            <dd className="mt-1 font-medium text-slate-900">{t(ticket.type)}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t("执行人")}</dt>
            <dd className="mt-1 font-medium text-slate-900">{t(resolvePersonName(ticket.owner) || "待分配")}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t("计划日期")}</dt>
            <dd className="tabular-nums mt-1 font-medium text-slate-900">{ticket.due || t("待排期")}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">{t("登记日期")}</dt>
            <dd className="tabular-nums mt-1 font-medium text-slate-900">{ticket.created}</dd>
          </div>
        </dl>

        {site && (
          <div className="rounded-lg border border-slate-200 p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs text-slate-500">{t("关联站点")}</div>
                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    navigate("site", { id: site.id });
                  }}
                  className="mt-0.5 flex items-center gap-1.5 text-left text-sm font-semibold text-slate-900 hover:text-emerald-700"
                >
                  <MapPin className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="truncate">{t(site.name)}</span>
                </button>
                <div className="mt-1 text-xs text-slate-500">
                  {t(site.address || site.region)}
                  {site.access ? ` · ${t(site.access)}` : ""}
                </div>
              </div>
              {nav && (
                <a
                  href={nav}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                  {t("Google 导航")}
                </a>
              )}
            </div>
          </div>
        )}

        {ticket.notes && (
          <div className="rounded-lg border border-slate-200 p-3.5">
            <div className="mb-1.5 text-xs font-medium text-slate-500">{t("现场记录")}</div>
            <p className="whitespace-pre-wrap text-[13px] text-slate-700">{t(ticket.notes)}</p>
          </div>
        )}

        {ticket.photos && ticket.photos.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-3.5">
            <div className="mb-2 text-xs font-medium text-slate-500">{t("现场照片")}</div>
            <PhotoGallery photos={ticket.photos} thumbClassName="h-16 w-20" />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          {renderPrimaryAction(ticket)}
          {isAdmin && ["assigned", "paused", "working"].includes(ticket.status) && (
            <Button
              variant="secondary"
              onClick={() => setModal({ type: "assign", ticketIds: [ticket.id] })}
            >
              <CalendarCog className="h-4 w-4" />
              {t("转派 / 改期")}
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              closeModal();
              navigate("ticket", { id: ticket.id });
            }}
          >
            {t("打开完整详情页")}
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </Sheet>
  );
};

export const TicketFormModal: React.FC = () => {
  const { db, modal, closeModal, getTicket, getSite, apiMutate, showToast } = useOps();
  const staffOptions = useStaffOptions(true);
  const { t, fmt } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "ticket-form";
  const parentId = open ? modal.parentId || "" : "";
  const original = parentId ? getTicket(parentId) : undefined;

  const [siteId, setSiteId] = useState("");
  const [type, setType] = useState<string>("故障维修");
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>("普通");
  const [due, setDue] = useState(today);
  const [owner, setOwner] = useState("");
  const [source, setSource] = useState("电话报修");
  const [description, setDescription] = useState("");
  const [review, setReview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setSiteId(modal.siteId || "");
    setType("故障维修");
    setTitle(original ? `${t(original.title)} · ${t("异常维修")}` : "");
    setPriority(original ? "高" : "普通");
    setDue(today);
    setOwner("");
    setSource(original ? "巡检转维修" : "电话报修");
    setDescription(original ? original.notes : "");
    setReview(false);
    setSaving(false);
    setError("");
  }, [open, modal, original, t]);

  const selectedSite = getSite(siteId);
  const relatedOpen = selectedSite
    ? db.tickets.filter(
        (item) => item.siteId === selectedSite.id && !["done", "cancelled"].includes(item.status)
      )
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError("");
    const site = getSite(siteId);
    if (!site) {
      setError(t("请选择有效的站点编号，可从输入建议中选择。"));
      return;
    }
    if (site.state !== "在管") {
      setError(t("该站点已暂停或终止服务。恢复在管后可新建工单。"));
      return;
    }
    if (!title.trim() || !description.trim()) {
      setError(t("工单标题和作业描述不能为空。"));
      return;
    }

    setSaving(true);
    try {
      const created = await apiMutate<{ id: string }>("api/tickets", "POST", {
        siteId: site.id,
        parentId: parentId || "",
        title: title.trim(),
        description: description.trim(),
        owner,
        type,
        priority,
        due,
        source,
        review,
      });
      closeModal();
      showToast("工单已登记");
      navigate("ticket", { id: created.id });
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(original ? "登记关联维修工单" : "新建工单")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldLabel label={t("关联站点")} required>
          <SiteCombobox sites={db.sites} value={siteId} onChange={setSiteId} />
        </FieldLabel>

        {selectedSite && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <MapPin className="h-3.5 w-3.5 text-emerald-700" />
              <strong className="text-slate-900">{t(selectedSite.name)}</strong>
              <Badge tone={selectedSite.state === "在管" ? "emerald" : "amber"}>
                {t(selectedSite.state)}
              </Badge>
            </div>
            {relatedOpen.length > 0 && (
              <div className="mt-2 space-y-1">
                <div className="text-slate-600">
                  {t("该站点有 {0} 张未结工单", fmt(relatedOpen.length))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {relatedOpen.slice(0, 3).map((item) => (
                    <a
                      key={item.id}
                      href={buildHashUrl("ticket", { id: item.id })}
                      onClick={(ev) => {
                        ev.preventDefault();
                        closeModal();
                        navigate("ticket", { id: item.id });
                      }}
                      className="font-medium text-emerald-700 underline underline-offset-2"
                    >
                      {t(item.title)}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("任务类型")}>
            <Select
              value={type}
              onValueChange={setType}
              triggerClassName="w-full"
              options={ticketTypes.map((tp) => ({ value: tp, label: t(tp) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("优先级")}>
            <Select
              value={priority}
              onValueChange={(v) => setPriority(v as Priority)}
              triggerClassName="w-full"
              options={["普通", "高", "紧急"].map((p) => ({ value: p, label: t(p) }))}
            />
          </FieldLabel>
          <FieldLabel label={t("工单标题")} required className="sm:col-span-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required />
          </FieldLabel>
          <FieldLabel label={t("计划日期")} required>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("执行人")}>
            <Select
              value={owner}
              onValueChange={setOwner}
              triggerClassName="w-full"
              options={[
                { value: "", label: t("先登记，稍后派工") },
                ...staffOptions,
              ]}
            />
          </FieldLabel>
          <FieldLabel label={t("登记来源")} className="sm:col-span-2">
            <Select
              value={source}
              onValueChange={setSource}
              triggerClassName="w-full"
              options={(original ? ["巡检转维修"] : ["电话报修", "聊天转录", "人工登记"]).map((s) => ({
                value: s,
                label: t(s),
              }))}
            />
          </FieldLabel>
          <FieldLabel label={t("报修 / 作业描述")} required className="sm:col-span-2">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={1200}
              required
            />
          </FieldLabel>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
          <Checkbox checked={review} onCheckedChange={setReview} />
          <span>{t("完工后需负责人验收")}</span>
        </label>

        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {t("创建工单")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const AssignModal: React.FC = () => {
  const {
    modal,
    closeModal,
    getTicket,
    apiMutate,
    clearBulkSelection,
    showToast,
    assignablePeople,
    canonicalPersonId,
  } = useOps();
  const staffOptions = useStaffOptions(true);
  const { t } = useI18n();

  const open = modal.type === "assign";
  const ids = open ? modal.ticketIds : [];
  const items = ids.map(getTicket).filter((tk): tk is Ticket => Boolean(tk));
  const single = items.length === 1 ? items[0] : null;

  const [owner, setOwner] = useState("");
  const [due, setDue] = useState(today);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setOwner(canonicalPersonId(single?.owner) || assignablePeople[0] || "");
    setDue(single?.due || today);
    setNotes("");
    setSaving(false);
    setError("");
  }, [open, single, assignablePeople, canonicalPersonId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!owner) {
      setError(t("请选择"));
      return;
    }
    setSaving(true);
    try {
      await apiMutate("api/tickets/assign", "POST", {
        ticketIds: items.map((item) => item.id),
        owner,
        due,
        notes: notes.trim(),
      });
      clearBulkSelection();
      closeModal();
      showToast("派工安排已保存");
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={single ? t("安排派工 / 改期") : t("批量派工 · {0} 项", items.length)}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("执行人")} required>
            <Select
              value={owner}
              onValueChange={setOwner}
              triggerClassName="w-full"
              options={staffOptions}
            />
          </FieldLabel>
          <FieldLabel label={t("计划日期")} required>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("安排说明")} className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary">
            {t("确认派工")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const FieldWorkModal: React.FC = () => {
  const {
    modal,
    closeModal,
    setModal,
    getTicket,
    getDraft,
    writeDraft,
    clearDraft,
    apiMutate,
    queueOfflineWork,
    showToast,
  } = useOps();
  const { t } = useI18n();

  const open = modal.type === "work";
  const ticket = open ? getTicket(modal.ticketId) : undefined;

  const [results, setResults] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [alertFollowup, setAlertFollowup] = useState(false);
  const [legacyDraftHint, setLegacyDraftHint] = useState(false);
  const [error, setError] = useState("");
  const [uploadingCount, setUploadingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const activeTicketRef = useRef<string | null>(null);
  const sessionRef = useRef(0);
  const submittingRef = useRef(false);
  const requestIdRef = useRef("");

  useEffect(() => {
    const ticketKey = open && ticket ? ticket.uid || ticket.id : null;
    if (activeTicketRef.current === ticketKey) return;
    activeTicketRef.current = ticketKey;
    sessionRef.current += 1;
    submittingRef.current = false;
    setUploadingCount(0);
    setSaving(false);
    if (!open || !ticket) return;
    requestIdRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const draft = getDraft(ticket.id, ticket.uid);
    const isLegacyDraft = Boolean(draft && draft.version !== 2 && ticket.checks.length > 0);
    setLegacyDraftHint(isLegacyDraft);
    setResults(
      isLegacyDraft
        ? ticket.checks.map(() => "")
        : ticket.checks.map((_, idx) => (draft?.results || ticket.results || [])[idx] || "")
    );
    setNotes(draft?.notes ?? ticket.notes ?? "");
    setPhotos(draft?.photos || ticket.photos || []);
    setAlertFollowup(Boolean(draft?.alert));
    setError("");
  }, [open, ticket, getDraft]);

  if (!open || !ticket) return null;

  const onFilesChange = async (files: FileList | null) => {
    if (!files || !files.length) return;
    if (photos.length + files.length > 6) {
      setError(t("每份记录最多保存 6 张照片。"));
      return;
    }
    const reqSession = sessionRef.current;
    setUploadingCount((c) => c + 1);
    setError("");
    try {
      const uploaded = await Promise.all([...files].map((f) => uploadCompressedPhoto(f, "field")));
      if (sessionRef.current !== reqSession) return;
      setPhotos((prev) => [...prev, ...uploaded].slice(0, 6));
    } catch (err) {
      if (sessionRef.current === reqSession) {
        setError(t((err as Error).message));
      }
    } finally {
      if (sessionRef.current === reqSession) {
        setUploadingCount((c) => Math.max(0, c - 1));
      }
    }
  };

  const handleSaveDraft = () => {
    if (uploadingCount > 0) return;
    try {
      writeDraft(
        ticket.id,
        { version: 2, ticketUid: ticket.uid, notes, photos, alert: alertFollowup, results },
        ticket.uid
      );
      setLegacyDraftHint(false);
      showToast("现场草稿已保存在此浏览器");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingCount > 0 || saving || submittingRef.current) return;
    setError("");
    if (
      ticket.checks.length > 0 &&
      ticket.checks.some((_, idx) => !["正常", "异常", "不适用"].includes(results[idx] || ""))
    ) {
      setError(t("请完成所有检查项的确认。"));
      return;
    }
    if (!notes.trim()) {
      setError(t("请填写发现的问题与处理结果。"));
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    try {
      const isOnline = typeof navigator === "undefined" || navigator.onLine;
      if (isOnline) {
        await apiMutate(`api/tickets/${encodeURIComponent(ticket.id)}/work`, "POST", {
          ticketUid: ticket.uid,
          requestId: requestIdRef.current,
          notes: notes.trim(),
          photos,
          results,
          alertFollowup,
        });
      } else {
        queueOfflineWork({
          ticketId: ticket.id,
          ticketUid: ticket.uid,
          siteId: ticket.siteId,
          ticketTitle: ticket.title,
          requestId: requestIdRef.current,
          notes: notes.trim(),
          photos,
          results,
          alertFollowup,
          status: "pending",
        });
      }
      clearDraft(ticket.id, ticket.uid);
      if (alertFollowup && isOnline) {
        setModal({ type: "ticket-form", siteId: ticket.siteId, parentId: ticket.id });
      } else {
        closeModal();
        showToast(isOnline ? "现场记录已提交" : "离线记录已保存，联网后恢复");
      }
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("填写现场记录")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {legacyDraftHint && (
          <Callout tone="warn">{t("原草稿来自旧版本，请重新确认下方检查项。")}</Callout>
        )}
        {ticket.checks.length > 0 && (
          <div className="space-y-2.5">
            {ticket.checks.map((check, idx) => (
              <div
                key={check}
                className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-3"
              >
                <span className="text-xs font-medium text-slate-800">{t(check)}</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["正常", "异常", "不适用"] as const).map((choice) => {
                    const selected = results[idx] === choice;
                    return (
                      <button
                        key={choice}
                        type="button"
                        onClick={() =>
                          setResults((prev) => prev.map((v, i) => (i === idx ? choice : v)))
                        }
                        className={`h-8 rounded-md border text-xs font-medium transition-colors ${
                          selected
                            ? choice === "异常"
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : choice === "正常"
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : "border-slate-300 bg-slate-200/70 text-slate-800"
                            : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {t(choice)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <FieldLabel label={t("发现的问题与处理结果")} required>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1600}
            required
          />
        </FieldLabel>

        <FieldLabel label={t("拍照 / 上传")}>
          <Input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              onFilesChange(e.target.files);
              e.target.value = "";
            }}
            className="h-auto py-1.5"
          />
        </FieldLabel>

        {photos.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {photos.map((src, i) => (
              <div key={i} className="relative">
                <img
                  src={src}
                  alt={t("现场照片 {0}", i + 1)}
                  className="h-16 w-20 rounded-md border border-slate-200 object-cover"
                />
                <button
                  type="button"
                  aria-label={t("删除照片")}
                  onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-white shadow hover:bg-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {legacyDraftHint && (
          <Callout tone="warn">{t("原草稿来自旧版本，请重新确认下方检查项。")}</Callout>
        )}
        {ticket.checks.length > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] text-slate-700">
            <Checkbox checked={alertFollowup} onCheckedChange={setAlertFollowup} />
            <span>{t("发现异常，提交后开关联维修单")}</span>
          </label>
        )}

        {uploadingCount > 0 && (
          <p className="text-xs font-medium text-emerald-700">{t("正在压缩并上传照片，请稍候...")}</p>
        )}
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" size="sm" onClick={handleSaveDraft} disabled={uploadingCount > 0}>
            {t("保存本机草稿")}
          </Button>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={closeModal}>
              {t("取消")}
            </Button>
            <Button type="submit" variant="primary" disabled={uploadingCount > 0 || saving}>
              {t("提交记录")}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};

export const ReviewModal: React.FC = () => {
  const { modal, closeModal, getTicket, transitionTicket } = useOps();
  const { t } = useI18n();
  const { navigate } = useRouter();
  const [saving, setSaving] = useState(false);

  const open = modal.type === "review-ticket";
  const ticket = open ? getTicket(modal.ticketId) : undefined;
  if (!open || !ticket) return null;

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (await transitionTicket(ticket.id, "done")) {
        closeModal();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("验收工单")}>
      <div className="space-y-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="font-semibold text-slate-900">{t(ticket.title)}</div>
          <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-slate-600">
            {t(ticket.notes || "暂无现场处理记录")}
          </p>
          {(ticket.photos?.length || ticket.results?.length) && (
            <button
              type="button"
              onClick={() => {
                closeModal();
                navigate("ticket", { id: ticket.id });
              }}
              className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
            >
              {t("查看完整现场记录")}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void confirm()}>
            <Check className="h-4 w-4" />
            {t("确认验收")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
};

export const ReasonModal: React.FC = () => {
  const { modal, closeModal, transitionTicket } = useOps();
  const { t } = useI18n();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const open = modal.type === "reason";
  useEffect(() => {
    if (open) {
      setReason("");
      setSaving(false);
      setError("");
    }
  }, [open]);

  if (!open) return null;

  const titleMap: Partial<Record<TicketStatus, string>> = {
    paused: "暂缓工单",
    cancelled: "取消工单",
    working: "退回返工",
  };
  const title = titleMap[modal.target] || "重新打开工单";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!reason.trim()) {
      setError(t("请填写操作原因。"));
      return;
    }
    setSaving(true);
    try {
      if (await transitionTicket(modal.ticketId, modal.target, reason.trim())) {
        closeModal();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t(title)} maxWidthClass="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldLabel label={t("说明原因")} required>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required />
        </FieldLabel>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant={modal.target === "cancelled" ? "danger" : "primary"}>
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const TicketSecondaryMenuItems = [
  { key: "assign", icon: CalendarCog },
  { key: "working", icon: Undo2 },
  { key: "paused", icon: Pause },
  { key: "cancelled", icon: XCircle },
  { key: "reopen", icon: RotateCcw },
] as const;

export { Callout };
