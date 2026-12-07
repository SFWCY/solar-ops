import React, { useEffect, useRef, useState } from "react";
import { LocateFixed, Upload, X } from "lucide-react";
import {
  buildStages,
  demoKits,
  surveyEvidence,
  today,
  validDate,
} from "@/data/seed";
import { useI18n } from "@/i18n";
import { useRouter } from "@/router/hash-router";
import { uploadCompressedPhoto, useOps, useStaffOptions } from "@/store/ops-store";
import type { StockMoveLine } from "@/types/ops";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { Callout } from "@/components/ui/Feedback";
import { FieldLabel, Input, Textarea } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";

export const SurveyModal: React.FC = () => {
  const { db, modal, closeModal, getBuild, getSite, availableTeams, isAdmin, staffDirectory, apiMutate, showToast } = useOps();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "build-survey";
  const siteId = open ? modal.siteId : undefined;
  const job = siteId ? getBuild(siteId) : undefined;
  const site = siteId ? getSite(siteId) : undefined;
  const issued = Boolean(
    job && db.stockMoves.some((move) => move.type === "出库" && move.siteIds?.includes(job.siteId))
  );

  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [region, setRegion] = useState("");
  const [meter, setMeter] = useState("");
  const [date, setDate] = useState(today);
  const [team, setTeam] = useState("");
  const [surveyor, setSurveyor] = useState("");
  const [assignmentOnly, setAssignmentOnly] = useState(false);
  const [installDate, setInstallDate] = useState("");
  const [kitId, setKitId] = useState(demoKits[0].id);
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [address, setAddress] = useState("");
  const [access, setAccess] = useState("");
  const [notes, setNotes] = useState("");
  const [docs, setDocs] = useState<Record<string, boolean>>({});
  const [docPhotos, setDocPhotos] = useState<Record<string, string>>({});
  const [uploadingCount, setUploadingCount] = useState(0);
  const [error, setError] = useState("");
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    setUploadingCount(0);
    if (!open) return;
    setName(site?.name || "");
    setContact(site?.contact || "");
    setRegion(site?.region || "");
    setMeter(job?.survey.meter || "");
    setDate(job?.survey.date || today);
    setTeam(job?.team || "");
    setSurveyor(job?.surveyor || "");
    setAssignmentOnly(Boolean(isAdmin && job && !job.survey.date));
    setInstallDate(job?.installDate || "");
    setKitId(job?.kitId || demoKits[0].id);
    setLat(site?.lat != null ? String(site.lat) : "");
    setLng(site?.lng != null ? String(site.lng) : "");
    setAddress(site?.address || "");
    setAccess(site?.access || "");
    setNotes(job?.survey.notes || "");
    setDocs(job?.survey.docs || {});
    setDocPhotos(job?.survey.docPhotos || {});
    setError("");
  }, [open, job, site, isAdmin]);

  const onDocPhotoChange = async (key: string, file: File | null) => {
    if (!file) return;
    const reqSession = sessionRef.current;
    setUploadingCount((c) => c + 1);
    setError("");
    try {
      const scope = key === "idCopy" || key === "householdCopy" ? "id_doc" : "field";
      const uploadedUrl = await uploadCompressedPhoto(file, scope);
      if (sessionRef.current !== reqSession) return;
      setDocPhotos((prev) => ({ ...prev, [key]: uploadedUrl }));
      setDocs((prev) => ({ ...prev, [key]: true }));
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingCount > 0) return;
    setError("");
    if (assignmentOnly && (!name.trim() || !region.trim() || !surveyor)) {
      setError(t("请填写站点、区域并选择勘查负责人。"));
      return;
    }
    if (!assignmentOnly && (!name.trim() || !contact.trim() || !region.trim() || !meter.trim())) {
      setError(t("请输入站点、区域、住户姓名和电表号。"));
      return;
    }
    if (!assignmentOnly && (!validDate(date) || (installDate && !validDate(installDate)))) {
      setError(t("请填写有效日期。"));
      return;
    }
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!assignmentOnly && (
      !lat.trim() ||
      !lng.trim() ||
      Math.abs(latNum) > 90 ||
      Math.abs(lngNum) > 180 ||
      !Number.isFinite(latNum + lngNum)
    )) {
      setError(t("请填写有效的经纬度。"));
      return;
    }

    try {
      const res = await apiMutate<{ siteId: string }>("api/construction/survey", "POST", {
        siteId: job?.siteId || "",
        name: name.trim(),
        contact: contact.trim(),
        region: region.trim(),
        meter: meter.trim(),
        date,
        ...(isAdmin ? { installDate, team, kitId, surveyor, assignmentOnly } : {}),
        lat: latNum,
        lng: lngNum,
        address: address.trim(),
        access: access.trim(),
        notes: notes.trim(),
        docs: Object.fromEntries(surveyEvidence.map(([key]) => [key, Boolean(docs[key])])),
        docPhotos,
      });
      closeModal();
      showToast("勘查记录已保存");
      navigate("buildjob", { id: res.siteId });
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(job ? (isAdmin ? "编辑勘查和安装排期" : "编辑勘查") : "新增住户勘查")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {isAdmin && !job?.survey.date && (
          <label className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-medium">
            <Checkbox checked={assignmentOnly} onCheckedChange={setAssignmentOnly} ariaLabel={t("仅下发勘查任务")} />
            {t("仅下发勘查任务")}
          </label>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("站点名称")} required>
            <Input aria-label={t("站点名称")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </FieldLabel>
          <FieldLabel label={t("住户姓名")} required={!assignmentOnly}>
            <Input aria-label={t("住户姓名")} value={contact} onChange={(e) => setContact(e.target.value)} maxLength={45} required={!assignmentOnly} />
          </FieldLabel>
          <FieldLabel label={t("区域 / 府")} required>
            <Input aria-label={t("区域 / 府")} value={region} onChange={(e) => setRegion(e.target.value)} maxLength={40} required />
          </FieldLabel>
          {!assignmentOnly && (
            <>
              <FieldLabel label={t("电表号")} required>
                <Input aria-label={t("电表号")} value={meter} onChange={(e) => setMeter(e.target.value)} maxLength={45} required />
              </FieldLabel>
              <FieldLabel label={t("勘查日期")} required>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
              </FieldLabel>
            </>
          )}
          {isAdmin && (
            <>
              <FieldLabel label={t("勘查负责人")}>
                <Select
                  value={surveyor}
                  ariaLabel={t("勘查负责人")}
                  onValueChange={setSurveyor}
                  triggerClassName="w-full"
                  options={[
                    { value: "", label: t("未指派") },
                    ...staffDirectory.filter((person) => person.role === "surveyor").map((person) => ({
                      value: person.id, label: `${person.name} · ${person.id}`,
                    })),
                    ...(surveyor && !staffDirectory.some((person) => person.id === surveyor && person.role === "surveyor")
                      ? [{ value: surveyor, label: surveyor }]
                      : []),
                  ]}
                />
              </FieldLabel>
              {!assignmentOnly && (
                <>
                  <FieldLabel label={t("安装大队")}>
                    <Select
                      value={team}
                      onValueChange={setTeam}
                      triggerClassName="w-full"
                      options={[
                        { value: "", label: t("待安排") },
                        ...availableTeams.map((tm) => ({ value: tm, label: t(tm) })),
                      ]}
                    />
                  </FieldLabel>
                  <FieldLabel label={t("计划安装日")}>
                    <Input type="date" value={installDate} onChange={(e) => setInstallDate(e.target.value)} />
                  </FieldLabel>
                  <FieldLabel label={t("物料套件")}>
                    <Select
                      value={kitId}
                      onValueChange={setKitId}
                      disabled={issued}
                      triggerClassName="w-full"
                      options={demoKits.map((k) => ({ value: k.id, label: t(k.name) }))}
                    />
                  </FieldLabel>
                </>
              )}
            </>
          )}
          {!assignmentOnly && (
            <>
              <FieldLabel label={t("纬度")} required>
                <Input
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  aria-label={t("纬度")} value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  required
                />
              </FieldLabel>
              <FieldLabel label={t("经度")} required>
                <Input
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  aria-label={t("经度")} value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  required
                />
              </FieldLabel>
              <div className="sm:col-span-2">
                <Button variant="secondary" size="sm" onClick={locateCurrent}>
                  <LocateFixed className="h-3.5 w-3.5" />
                  {t("采集当前位置")}
                </Button>
              </div>
            </>
          )}
          <FieldLabel label={t("详细地址")}>
            <Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={150} />
          </FieldLabel>
          <FieldLabel label={t("到达说明")}>
            <Input value={access} onChange={(e) => setAccess(e.target.value)} maxLength={300} />
          </FieldLabel>
          <FieldLabel label={t("勘查记录")} className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={650} />
          </FieldLabel>
        </div>

        {!assignmentOnly && <fieldset className="rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-medium text-slate-700">{t("前期勘查资料")}</legend>
          <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {surveyEvidence.map(([key, label]) => {
              const photo = docPhotos[key];
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-md border border-slate-200/80 bg-slate-50/70 p-2"
                >
                  <label className="flex min-w-0 cursor-pointer items-center gap-2 text-xs text-slate-700">
                    <Checkbox
                      checked={Boolean(docs[key])}
                      onCheckedChange={(checked) => setDocs((prev) => ({ ...prev, [key]: checked }))}
                    />
                    <span className="truncate">{t(label)}</span>
                  </label>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {photo && (
                      <div className="relative">
                        <img
                          src={photo}
                          alt={t(label)}
                          className="h-8 w-10 rounded border border-slate-200 object-cover"
                        />
                        <button
                          type="button"
                          aria-label={t("删除照片")}
                          onClick={() => {
                            setDocPhotos((prev) => {
                              const next = { ...prev };
                              delete next[key];
                              return next;
                            });
                            setDocs((prev) => ({ ...prev, [key]: false }));
                          }}
                          className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white hover:bg-rose-600"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    )}
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3 w-3 text-emerald-600" />
                      <span>{t(photo ? "替换照片" : "上传照片")}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) => {
                          onDocPhotoChange(key, e.target.files?.[0] || null);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>}

        {uploadingCount > 0 && (
          <p className="text-xs font-medium text-emerald-700">{t("正在压缩并上传照片，请稍候...")}</p>
        )}
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={uploadingCount > 0}>
            {t(assignmentOnly ? "下发勘查" : "保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const StageModal: React.FC = () => {
  const {
    modal,
    closeModal,
    getBuild,
    tech,
    currentUser,
    availableTeams,
    canonicalPersonId,
    apiMutate,
    showToast,
  } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();

  const open = modal.type === "build-stage";
  const job = open ? getBuild(modal.siteId) : undefined;
  const stageIndex = open ? modal.stageIndex : 0;
  const stage = buildStages[stageIndex];
  const current = job?.entries.find((item) => item.stage === stageIndex);
  const advance = Boolean(job && stageIndex > job.stage);

  const [date, setDate] = useState(today);
  const [author, setAuthor] = useState(tech);
  const [notes, setNotes] = useState("");
  const [evidence, setEvidence] = useState<string[]>([]);
  const [evidencePhotos, setEvidencePhotos] = useState<Record<string, string[]>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [sample, setSample] = useState(false);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const sessionRef = useRef(0);
  const submittingRef = useRef(false);
  const baseVersionRef = useRef<number>(0);

  useEffect(() => {
    sessionRef.current += 1;
    submittingRef.current = false;
    setUploadingCount(0);
    setSaving(false);
    if (!open || !job || !stage) return;
    baseVersionRef.current = current ? current.version || 1 : 0;
    setDate(current?.date || today);
    setAuthor(canonicalPersonId(current?.author) || currentUser?.username || tech);
    setNotes(current?.notes || "");
    setEvidence(current?.evidence || []);
    setEvidencePhotos(current?.evidencePhotos ? structuredClone(current.evidencePhotos) : {});
    setPhotos(current?.photos || []);
    setSample(Boolean(current?.sample));
    setError("");
  }, [open, job, stage, current, currentUser, tech, canonicalPersonId]);

  if (!open || !job || !stage) return null;

  const totalStagePhotoCount =
    photos.length + Object.values(evidencePhotos).reduce((sum, list) => sum + list.length, 0);

  const onEvidenceFilesChange = async (evLabel: string, files: FileList | null) => {
    if (!files || !files.length) return;
    if (totalStagePhotoCount + files.length > 8) {
      setError(t("每阶段最多上传 8 张照片。"));
      return;
    }
    const reqSession = sessionRef.current;
    setUploadingCount((c) => c + 1);
    setError("");
    try {
      const uploaded = await Promise.all([...files].map((f) => uploadCompressedPhoto(f, "field")));
      if (sessionRef.current !== reqSession) return;
      setEvidencePhotos((prev) => ({
        ...prev,
        [evLabel]: [...(prev[evLabel] || []), ...uploaded],
      }));
      setEvidence((prev) => (prev.includes(evLabel) ? prev : [...prev, evLabel]));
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

  const onFilesChange = async (files: FileList | null) => {
    if (!files || !files.length) return;
    if (totalStagePhotoCount + files.length > 8) {
      setError(t("每阶段最多上传 8 张照片。"));
      return;
    }
    const reqSession = sessionRef.current;
    setUploadingCount((c) => c + 1);
    setError("");
    try {
      const uploaded = await Promise.all([...files].map((f) => uploadCompressedPhoto(f, "field")));
      if (sessionRef.current !== reqSession) return;
      setPhotos((prev) => [...prev, ...uploaded]);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingCount > 0 || saving || submittingRef.current) return;
    setError("");
    if (!notes.trim() || !validDate(date) || date > today) {
      setError(t("请填写说明和实际记录日期。"));
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    try {
      const cleanedEvidencePhotos: Record<string, string[]> = {};
      for (const [evKey, imgs] of Object.entries(evidencePhotos)) {
        if (imgs.length > 0) cleanedEvidencePhotos[evKey] = imgs;
      }
      await apiMutate(
        `api/construction/${encodeURIComponent(job.siteId)}/stages/${stageIndex}`,
        "PUT",
        {
          date,
          notes: notes.trim(),
          photos,
          evidence,
          evidencePhotos: cleanedEvidencePhotos,
          sample,
          author,
          expectedVersion: baseVersionRef.current,
        }
      );
      closeModal();
      showToast(advance ? t("阶段已更新 · {0}", t(stage.label)) : "工序留档已保存");
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(advance ? "进入阶段 · {0}" : "编辑留档 · {0}", t(stage.label))}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("记录日期")} required>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("登记人员")} required>
            <Select
              value={author}
              onValueChange={setAuthor}
              triggerClassName="w-full"
              options={[
                ...staffOptions,
                ...availableTeams.map((tm) => ({ value: tm, label: t(tm) })),
              ]}
            />
          </FieldLabel>
          <FieldLabel label={t("施工说明")} required className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1600} required />
          </FieldLabel>
        </div>

        <fieldset className="rounded-lg border border-slate-200 p-3">
          <legend className="px-1 text-xs font-medium text-slate-700">{t("工序资料与对应照片")}</legend>
          <div className="mt-1 space-y-2.5">
            {stage.evidence.map((label) => {
              const evPhotos = evidencePhotos[label] || [];
              return (
                <div
                  key={label}
                  className="space-y-2 rounded-md border border-slate-200/80 bg-slate-50/60 p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-slate-800">
                      <Checkbox
                        checked={evidence.includes(label)}
                        onCheckedChange={(checked) =>
                          setEvidence((prev) =>
                            checked
                              ? prev.includes(label)
                                ? prev
                                : [...prev, label]
                              : prev.filter((item) => item !== label)
                          )
                        }
                      />
                      <span>{t(label)}</span>
                    </label>
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
                      <Upload className="h-3 w-3 text-emerald-600" />
                      <span>{t("上传工序照片")}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          void onEvidenceFilesChange(label, e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  {evPhotos.length > 0 && (
                    <div className="flex flex-wrap gap-2 pl-6">
                      {evPhotos.map((src, i) => (
                        <div key={i} className="relative">
                          <img
                            src={src}
                            alt={`${t(label)} ${i + 1}`}
                            className="h-14 w-18 rounded border border-slate-200 object-cover"
                          />
                          <button
                            type="button"
                            aria-label={t("删除照片")}
                            onClick={() =>
                              setEvidencePhotos((prev) => ({
                                ...prev,
                                [label]: (prev[label] || []).filter((_, idx) => idx !== i),
                              }))
                            }
                            className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white shadow hover:bg-rose-600"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <FieldLabel label={t("补充现场照片")}>
          <Input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => {
              void onFilesChange(e.target.files);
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

        {uploadingCount > 0 && (
          <p className="text-xs font-medium text-emerald-700">{t("正在压缩并上传照片，请稍候...")}</p>
        )}
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={uploadingCount > 0 || saving}>
            {t("保存")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const HandoffModal: React.FC = () => {
  const { modal, closeModal, getBuild, assignablePeople, apiMutate, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "build-handoff";
  const job = open ? getBuild(modal.siteId) : undefined;
  const approved = job?.entries.find((e) => e.stage === 5)?.date || "";

  const [owner, setOwner] = useState<string>("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setOwner(assignablePeople[0] || "");
      setDate(today);
      setError("");
    }
  }, [open, assignablePeople]);

  if (!open || !job || job.stage !== 5 || job.handoff) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!validDate(date) || (approved && date < approved) || date > today) {
      setError(t("移交日期需在并网通过日与今天之间。"));
      return;
    }
    try {
      await apiMutate(`api/construction/${encodeURIComponent(job.siteId)}/handoff`, "POST", {
        date,
        owner,
      });
      closeModal();
      showToast("站点已移交，7 年服务期已建立");
      navigate("site", { id: job.siteId });
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("并网审核通过 · 移交运维")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("运维负责人")} required>
            <Select
              value={owner}
              onValueChange={setOwner}
              triggerClassName="w-full"
              options={staffOptions}
            />
          </FieldLabel>
          <FieldLabel label={t("服务开始日期")} required>
            <Input
              type="date"
              value={date}
              min={approved}
              max={today}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </FieldLabel>
        </div>
        <p className="text-xs text-slate-500">
          {t("沿用同一站点档案。演示以移交日期起算 7 个自然年，合同口径待确认。")}
        </p>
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

export const ServiceTermModal: React.FC = () => {
  const { modal, closeModal, getSite, apiMutate, showToast } = useOps();
  const { t } = useI18n();

  const open = modal.type === "service-edit";
  const site = open ? getSite(modal.siteId) : undefined;

  const [start, setStart] = useState(today);
  const [source, setSource] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open && site) {
      setStart(site.service?.start || today);
      setSource("");
      setError("");
    }
  }, [open, site]);

  if (!open || !site || site.state === "待移交") return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const year = Number(start.slice(0, 4));
    if (!validDate(start) || year < 1900 || year > 9992 || !source.trim()) {
      setError(t("请输入有效的服务开始日期和依据。"));
      return;
    }
    try {
      await apiMutate(`api/sites/${encodeURIComponent(site.id)}/service`, "PATCH", {
        start,
        source: source.trim(),
      });
      closeModal();
      showToast("运维服务期已保存");
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("登记 7 年运维服务期")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("合同确认的服务开始日")} required>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("补录依据 / 调整原因")} required>
            <Input value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} required />
          </FieldLabel>
        </div>
        <p className="text-xs text-slate-500">{t("系统按开始日计算 7 个自然年的到期日期。")}</p>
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

export const SkuModal: React.FC = () => {
  const { db, modal, closeModal, apiMutate, showToast } = useOps();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "sku-form";
  const existing = open && modal.skuId ? db.skus.find((s) => s.id === modal.skuId) : undefined;

  const [id, setId] = useState("");
  const [model, setModel] = useState("");
  const [unit, setUnit] = useState("");
  const [min, setMin] = useState("0");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setId(existing?.id || "");
    setModel(existing?.model || "");
    setUnit(existing?.unit || "");
    setMin(String(existing?.min ?? 0));
    setError("");
  }, [open, existing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const key = id.trim().toUpperCase();
    const minNum = Number(min);
    if (!/^[A-Z0-9-]{1,24}$/.test(key) || !model.trim() || !unit.trim() || !Number.isSafeInteger(minNum) || minNum < 0) {
      setError(t("请填写有效的编码、型号、单位和库存下限。"));
      return;
    }
    try {
      if (existing) {
        await apiMutate(`api/skus/${encodeURIComponent(existing.id)}`, "PATCH", {
          model: model.trim(),
          unit: unit.trim(),
          min: minNum,
        });
      } else {
        await apiMutate("api/skus", "POST", {
          id: key,
          model: model.trim(),
          unit: unit.trim(),
          min: minNum,
        });
      }
      closeModal();
      showToast("物料型号已保存");
      navigate("warehouse", { tab: "stock" });
    } catch (err) {
      setError(t((err as Error).message));
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(existing ? "编辑物料型号" : "新增物料型号")}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("物料编码")} required>
            <Input
              value={id}
              onChange={(e) => setId(e.target.value)}
              readOnly={Boolean(existing)}
              maxLength={24}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("名称及型号")} required>
            <Input value={model} onChange={(e) => setModel(e.target.value)} maxLength={60} required />
          </FieldLabel>
          <FieldLabel label={t("单位")} required>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={10} required />
          </FieldLabel>
          <FieldLabel label={t("最低库存")} required>
            <Input
              type="number"
              min="0"
              step="1"
              max="1000000"
              value={min}
              onChange={(e) => setMin(e.target.value)}
              required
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

export const StockReceiveModal: React.FC = () => {
  const { db, modal, closeModal, tech, currentUser, apiMutate, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t } = useI18n();
  const { navigate } = useRouter();

  const open = modal.type === "stock-receive";
  const [sku, setSku] = useState("");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(today);
  const [operator, setOperator] = useState(currentUser?.username || tech);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const requestIdRef = useRef("");

  useEffect(() => {
    if (!open) return;
    submittingRef.current = false;
    setSaving(false);
    requestIdRef.current =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    setSku(modal.skuId || db.skus[0]?.id || "");
    setQty("");
    setDate(today);
    setOperator(currentUser?.username || tech);
    setNotes("");
    setError("");
  }, [open, modal, db.skus, currentUser, tech]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || submittingRef.current) return;
    setError("");
    const qtyNum = Number(qty);
    if (!Number.isSafeInteger(qtyNum) || qtyNum <= 0 || !validDate(date) || date > today) {
      setError(t("请填写有效的进货日期和数量。"));
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    try {
      await apiMutate("api/stock-moves/receive", "POST", {
        sku,
        qty: qtyNum,
        date,
        operator,
        notes: notes.trim(),
        requestId: requestIdRef.current,
      });
      closeModal();
      showToast("进货已入库并更新结存");
      navigate("warehouse", { tab: "stock" });
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("登记进货入库")}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FieldLabel label={t("物料型号")} required>
            <Select
              value={sku}
              onValueChange={setSku}
              triggerClassName="w-full"
              options={db.skus.map((s) => ({
                value: s.id,
                label: `${s.id} · ${t(s.model)}（${t(s.unit)}）`,
              }))}
            />
          </FieldLabel>
          <FieldLabel label={t("进货数量")} required>
            <Input
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              required
            />
          </FieldLabel>
          <FieldLabel label={t("进货日期")} required>
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
          </FieldLabel>
          <FieldLabel label={t("经手人")} required>
            <Select
              value={operator}
              onValueChange={setOperator}
              triggerClassName="w-full"
              options={staffOptions}
            />
          </FieldLabel>
          <FieldLabel label={t("批次或备注")} className="sm:col-span-2">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} />
          </FieldLabel>
        </div>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {t("确认入库")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

export const StockIssueModal: React.FC = () => {
  const { db, modal, closeModal, stockBalance, tech, currentUser, apiMutate, showToast } = useOps();
  const staffOptions = useStaffOptions();
  const { t, fmt } = useI18n();

  const open = modal.type === "stock-issue";
  const date = open ? modal.date : today;
  const team = open ? modal.team : "";

  const [outDate, setOutDate] = useState(today);
  const [operator, setOperator] = useState(currentUser?.username || tech);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const requestIdRef = useRef("");
  const initialBatchRef = useRef<{ siteId: string; kitId: string }[]>([]);

  const issuedSites = new Set(
    db.stockMoves.filter((m) => m.type === "出库").flatMap((m) => m.siteIds || [])
  );
  const pendingJobs = db.construction.filter(
    (job) =>
      job.installDate === date &&
      (!team || job.team === team) &&
      !issuedSites.has(job.siteId) &&
      !job.handoff
  );

  useEffect(() => {
    if (open) {
      submittingRef.current = false;
      setSaving(false);
      requestIdRef.current =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      setOutDate(today);
      setOperator(currentUser?.username || tech);
      setNotes("");
      setError("");
      const curIssued = new Set(
        db.stockMoves.filter((m) => m.type === "出库").flatMap((m) => m.siteIds || [])
      );
      initialBatchRef.current = db.construction
        .filter(
          (job) =>
            job.installDate === date &&
            (!team || job.team === team) &&
            !curIssued.has(job.siteId) &&
            !job.handoff
        )
        .map((j) => ({ siteId: j.siteId, kitId: j.kitId }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, date, team, tech]);

  if (!open) return null;

  const lineSlots = new Map<string, number>();
  for (const job of pendingJobs) {
    const kit = demoKits.find((k) => k.id === job.kitId);
    if (!kit) continue;
    for (const [sku, qty] of Object.entries(kit.amounts)) {
      lineSlots.set(sku, (lineSlots.get(sku) || 0) + qty);
    }
  }
  const pendingLines: StockMoveLine[] = Array.from(lineSlots, ([sku, qty]) => ({ sku, qty }));
  const shortages = pendingLines.filter(({ sku, qty }) => qty > (stockBalance.get(sku) || 0));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || submittingRef.current) return;
    setError("");
    if (pendingJobs.length === 0) {
      setError(t("当前批次已失效，没有待发料住户。"));
      return;
    }
    if (!validDate(outDate) || outDate > today) {
      setError(t("请填写有效的实际出库日期。"));
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    try {
      const res = await apiMutate<{ issuedCount: number }>("api/stock-moves/issue", "POST", {
        installDate: date,
        date: outDate,
        team,
        operator,
        notes: notes.trim(),
        requestId: requestIdRef.current,
        expectedBatch: initialBatchRef.current.map((j) => ({ siteId: j.siteId, kitId: j.kitId })),
      });
      closeModal();
      showToast(t("已完成 {0} 户安装物料出库", fmt(res.issuedCount || pendingJobs.length)));
    } catch (err) {
      setError(t((err as Error).message));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => !v && closeModal()}
      title={t(shortages.length ? "库存不足" : "确认安装物料出库")}
    >
      {shortages.length > 0 ? (
        <div className="space-y-4">
          <Callout tone="warn">
            {t("以下型号缺货：{0}。本批出库未保存，补货后可重试。", shortages.map((s) => s.sku).join("、"))}
          </Callout>
          <div className="flex justify-end">
            <Button variant="primary" onClick={closeModal}>
              {t("关闭")}
            </Button>
          </div>
        </div>
      ) : pendingJobs.length === 0 ? (
        <div className="space-y-4">
          <Callout tone="warn">{t("当前批次已失效，没有待发料住户。")}</Callout>
          <div className="flex justify-end">
            <Button variant="primary" onClick={closeModal}>
              {t("关闭")}
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600">
            {t(
              "计划安装日期 {0} · {1} · 共 {2} 户。保存后更新库存，并记录各户和实际出库日期。",
              date,
              t(team || "全部安装大队"),
              fmt(pendingJobs.length)
            )}
          </p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
            {pendingLines.map(({ sku, qty }) => `${sku} × ${qty}`).join(" · ")}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldLabel label={t("实际出库日期")} required>
              <Input type="date" value={outDate} max={today} onChange={(e) => setOutDate(e.target.value)} required />
            </FieldLabel>
            <FieldLabel label={t("经手人")} required>
              <Select
                value={operator}
                onValueChange={setOperator}
                triggerClassName="w-full"
                options={staffOptions}
              />
            </FieldLabel>
            <FieldLabel label={t("备注")} className="sm:col-span-2">
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} />
            </FieldLabel>
          </div>
          {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <Button variant="secondary" onClick={closeModal}>
              {t("取消")}
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {t("确认出库")}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
};
