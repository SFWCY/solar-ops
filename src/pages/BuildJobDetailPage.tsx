import React, { useMemo } from "react";
import { Camera, Check, ClipboardCheck, Navigation, Sun, Upload } from "lucide-react";
import { buildStages, demoKits, surveyEvidence } from "@/data/seed";
import { useI18n } from "@/i18n";
import { collectStagePhotos, coordinates, formatRemainingTerm, googleNavUrl, isDemoPhotoSrc, isSafePhotoSrc, serviceInfo } from "@/lib/geo";
import { useRouter } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, PageHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/Feedback";
import { PhotoGallery, type PhotoItem } from "@/components/ui/PhotoGallery";

export const BuildJobDetailPage: React.FC = () => {
  const { params, navigate } = useRouter();
  const { t, fmt } = useI18n();
  const { db, getBuild, getSite, resolvePersonName, setModal, currentUser, isAdmin, canRecordFieldWork } = useOps();

  const job = getBuild(params.id);
  const site = getSite(params.id);

  const allWorkflowPhotos = useMemo<PhotoItem[]>(() => {
    if (!job) return [];
    const list: PhotoItem[] = [];
    for (const [key, label] of surveyEvidence) {
      const p = job.survey.docPhotos?.[key];
      if (isSafePhotoSrc(p)) {
        list.push({
          src: p!,
          caption: `${t(label)}${isDemoPhotoSrc(p) ? ` · ${t("演示样图")}` : ""}`,
        });
      }
    }
    for (const entry of job.entries) {
      const stageLabel = buildStages[entry.stage]?.label || "";
      for (const item of collectStagePhotos(entry, entry.stage)) {
        list.push({
          src: item.src,
          caption: `${t(stageLabel)}${item.evidence ? ` · ${t(item.evidence)}` : ""}${
            item.demo ? ` · ${t("演示样图")}` : ""
          }`,
        });
      }
    }
    return list;
  }, [job, t]);

  if (!job || !site) {
    return (
      <PageHeader
        title={t(currentUser?.role === "surveyor" ? "勘查记录未找到" : "施工记录未找到")}
        actions={
          <Button variant="secondary" onClick={() => navigate("build")}>
            {t(currentUser?.role === "surveyor" ? "我的勘查" : "返回勘查与施工")}
          </Button>
        }
      />
    );
  }

  const nav = googleNavUrl(site);
  if (currentUser?.role === "surveyor") {
    const details = [
      ["住户姓名", site.contact],
      ["电表号", job.survey.meter],
      ["勘查日期", job.survey.date],
      ["所在区域", site.region],
      ["精确定位", coordinates(site) ? `${site.lat}, ${site.lng}` : ""],
      ["地址 / 到达说明", [site.address, site.access].filter(Boolean).join(" · ")],
    ];
    return (
      <div className="space-y-4">
        <PageHeader
          title={site.name}
          subtitle={`${site.id} · ${site.region}`}
          actions={
            <>
              <Button variant="secondary" onClick={() => navigate("build")}>{t("我的勘查")}</Button>
              {!job.surveyLocked && (
                <Button variant="primary" onClick={() => setModal({ type: "build-survey", siteId: site.id })}>
                  {t("编辑勘查")}
                </Button>
              )}
            </>
          }
        />
        <Card>
          <CardHeader title={t("前期勘查")} actions={
            nav && <a className="flex items-center gap-1.5 text-sm font-medium text-emerald-700" href={nav} target="_blank" rel="noreferrer">
              <Navigation className="h-4 w-4" />{t("Google 导航")}
            </a>
          } />
          <div className="space-y-4 p-4">
            {job.surveyLocked && <p className="text-sm text-slate-500">{t("施工已开始，勘查资料已锁定。")}</p>}
            <dl className="grid grid-cols-2 gap-3">
              {details.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-slate-500">{t(label)}</dt>
                  <dd className="mt-1 break-words text-sm text-slate-900">{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {job.survey.notes && <p className="whitespace-pre-wrap text-sm text-slate-700">{job.survey.notes}</p>}
          </div>
        </Card>
        <Card>
          <CardHeader title={t("勘查资料照片")} />
          <div className="p-4">
            {allWorkflowPhotos.length ? <PhotoGallery photos={allWorkflowPhotos} downloadPrefix={site.id} /> :
              <EmptyState message={t("尚未上传照片")} />}
          </div>
        </Card>
      </div>
    );
  }

  const kit = demoKits.find((k) => k.id === job.kitId);
  const issueMove = db.stockMoves.find(
    (move) => move.type === "出库" && move.siteIds?.includes(job.siteId)
  );
  const svc = serviceInfo(site);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t(site.name)}
        subtitle={`${site.id} · ${t(site.region)} · ${t(job.team || "待安排安装队")}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => navigate("build")}>
              {t("施工列表")}
            </Button>
            {nav && (
              <a
                href={nav}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-hairline hover:bg-slate-50"
              >
                <Navigation className="h-3.5 w-3.5 text-emerald-600" />
                {t("Google 导航")}
              </a>
            )}
            {canRecordFieldWork && !!job.survey.date && job.stage < 5 ? (
              <Button
                variant="primary"
                onClick={() =>
                  setModal({ type: "build-stage", siteId: job.siteId, stageIndex: job.stage + 1 })
                }
              >
                <Check className="h-4 w-4" />
                {t("进入下一阶段")}
              </Button>
            ) : isAdmin && job.stage === 5 && !job.handoff ? (
              <Button
                variant="primary"
                onClick={() => setModal({ type: "build-handoff", siteId: job.siteId })}
              >
                <ClipboardCheck className="h-4 w-4" />
                {t("移交运维")}
              </Button>
            ) : job.handoff ? (
              <Button variant="primary" onClick={() => navigate("site", { id: site.id })}>
                <Sun className="h-4 w-4" />
                {t("查看运维档案")}
              </Button>
            ) : null}
          </>
        }
      />

      {/* 6-Stage Milestone Progress Strip */}
      <Card className="p-4">
        <ol className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-nowrap sm:items-center sm:gap-2">
          {buildStages.map((stage, idx) => {
            const complete = idx < job.stage || Boolean(job.handoff);
            const current = idx === job.stage && !job.handoff;
            return (
              <li key={stage.label} className="flex min-w-0 items-center gap-2 sm:flex-1 sm:last:flex-none">
                <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                      complete && "border-emerald-300 bg-emerald-50 text-emerald-700",
                      current && "border-4 border-emerald-600 bg-white",
                      !complete && !current && "border-slate-300 bg-white"
                    )}
                  >
                    {complete && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </span>
                  <span className={cn("truncate", complete || current ? "text-emerald-800" : "text-slate-500")}>
                    {t(stage.label)}
                  </span>
                </span>
                {idx < buildStages.length - 1 && (
                  <span
                    className={cn(
                      "hidden h-px min-w-[10px] flex-1 sm:block",
                      complete ? "bg-emerald-300" : "bg-slate-200"
                    )}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </Card>

      {/* Full-Workflow Photo Gallery Strip */}
      {allWorkflowPhotos.length > 0 && (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Camera className="h-4 w-4 text-emerald-600" />
                <span>{t("全流程照片画廊")}</span>
              </span>
            }
            subtitle={t("点击照片查看大图")}
            actions={
              <Badge tone="emerald">{t("{0} 张照片", fmt(allWorkflowPhotos.length))}</Badge>
            }
          />
          <div className="p-4">
            <PhotoGallery
              photos={allWorkflowPhotos}
              thumbClassName="h-20 w-28"
              downloadPrefix={site.id}
            />
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.45fr_1fr]">
        <Card>
          <CardHeader title={t("施工与并网记录")} />
          <div className="space-y-3 p-4">
            {buildStages.map((stage, idx) => {
              const record = job.entries.find((item) => item.stage === idx);
              const active = idx === job.stage;
              const stagePhotos = collectStagePhotos(record, idx);
              const extraPhotos: PhotoItem[] = [
                ...(record?.photos || [])
                  .filter((p) => isSafePhotoSrc(p))
                  .map((src) => ({
                    src,
                    caption: `${t(stage.label)}${isDemoPhotoSrc(src) ? ` · ${t("演示样图")}` : ""}`,
                  })),
                ...(record?.sample
                  ? [{ src: "./photos/roof-install.jpg", caption: `${t(stage.label)} · ${t("演示样图")}` }]
                  : []),
              ];

              return (
                <div
                  key={stage.label}
                  className={cn(
                    "rounded-lg border p-3.5",
                    active
                      ? "border-emerald-300 border-l-4 border-l-emerald-600 bg-emerald-50/40"
                      : "border-slate-200 bg-white"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{t(stage.label)}</span>
                      {active && <Badge tone={stage.color}>{t("当前阶段")}</Badge>}
                      {stagePhotos.length > 0 && (
                        <Badge tone="slate">{t("{0} 张照片", fmt(stagePhotos.length))}</Badge>
                      )}
                    </div>
                    {canRecordFieldWork && idx <= job.stage && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setModal({ type: "build-stage", siteId: job.siteId, stageIndex: idx })
                        }
                      >
                        <Upload className="h-3.5 w-3.5 text-emerald-600" />
                        {t(record ? "编辑留档" : "新增留档")}
                      </Button>
                    )}
                  </div>

                  {record ? (
                    <div className="mt-2 space-y-2 text-[13px]">
                      <p className="whitespace-pre-wrap text-slate-700">
                        {t(record.notes || "暂无说明")}
                      </p>
                      <p className="tabular-nums text-xs text-slate-500">
                        {record.date} · {t(resolvePersonName(record.author))}
                        {record.updated ? ` · ${t("编辑于 {0}", record.updated)}` : ""}
                      </p>
                      <div className="space-y-2 rounded-md border border-slate-100 bg-slate-50/60 p-2.5">
                        {stage.evidence.map((ev) => {
                          const bound = (record.evidencePhotos?.[ev] || []).filter((p) => isSafePhotoSrc(p));
                          const checked = record.evidence.includes(ev) || bound.length > 0;
                          return (
                            <div key={ev} className="space-y-1.5 border-b border-slate-100 pb-2 last:border-b-0 last:pb-0">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className={checked ? "font-medium text-slate-800" : "text-slate-500"}>
                                  {checked ? "✓ " : "○ "}
                                  {t(ev)}
                                </span>
                                <Badge tone={bound.length > 0 ? "emerald" : checked ? "sky" : "slate"}>
                                  {bound.length > 0
                                    ? t("{0} 张照片", fmt(bound.length))
                                    : t(checked ? "已确认无图" : "未完成")}
                                </Badge>
                              </div>
                              {bound.length > 0 && (
                                <PhotoGallery
                                  photos={bound.map((src) => ({
                                    src,
                                    caption: `${t(ev)}${isDemoPhotoSrc(src) ? ` · ${t("演示样图")}` : ""}`,
                                  }))}
                                  thumbClassName="h-16 w-22"
                                  downloadPrefix={`${site.id}-stage-${idx}-${ev}`}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {extraPhotos.length > 0 && (
                        <PhotoGallery
                          photos={extraPhotos}
                          thumbClassName="h-18 w-24"
                          downloadPrefix={`${site.id}-stage-${idx}`}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs text-slate-400">
                      {t("留档类别：{0}", stage.evidence.map((ev) => t(ev)).join("、"))}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title={t("前期勘查")}
              actions={isAdmin && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setModal({ type: "build-survey", siteId: job.siteId })}
                >
                  {t("编辑勘查")}
                </Button>
              )}
            />
            <div className="space-y-3 p-4">
              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="text-xs text-slate-500">{t("住户姓名")}</dt>
                  <dd className="mt-0.5 text-slate-900">{t(site.contact)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("电表号")}</dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-800">{job.survey.meter}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">{t("勘查日期")}</dt>
                  <dd className="tabular-nums mt-0.5 text-slate-800">{job.survey.date}</dd>
                </div>
                {job.surveyor && (
                  <div>
                    <dt className="text-xs text-slate-500">{t("勘查负责人")}</dt>
                    <dd className="mt-0.5 text-slate-800">{resolvePersonName(job.surveyor)}</dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs text-slate-500">{t("所在区域")}</dt>
                  <dd className="mt-0.5 text-slate-800">{t(site.region)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">{t("精确定位")}</dt>
                  <dd className="mt-0.5 font-mono text-xs text-slate-700">
                    {coordinates(site) ? `${site.lat}, ${site.lng}` : "—"}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">{t("地址 / 到达说明")}</dt>
                  <dd className="mt-0.5 text-slate-800">
                    {[site.address, site.access].filter(Boolean).map((s) => t(s)).join(" · ") || "—"}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-slate-500">{t("勘查说明")}</dt>
                  <dd className="mt-0.5 text-slate-700">{t(job.survey.notes) || "—"}</dd>
                </div>
              </dl>

              <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {surveyEvidence.filter(([key]) => currentUser?.role !== "field" || !["idCopy", "householdCopy"].includes(key)).map(([key, label]) => {
                  const photo = job.survey.docPhotos?.[key];
                  const hasPhoto = isSafePhotoSrc(photo);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-slate-700">{t(label)}</span>
                        <div className="mt-0.5">
                          <Badge tone={hasPhoto || job.survey.docs[key] ? "emerald" : "slate"}>
                            {t(
                              hasPhoto
                                ? isDemoPhotoSrc(photo)
                                  ? "演示样图"
                                  : "已上传"
                                : job.survey.docs[key]
                                  ? "样例已登记"
                                  : "待补"
                            )}
                          </Badge>
                        </div>
                      </div>
                      {hasPhoto && (
                        <PhotoGallery
                          photos={[
                            {
                              src: photo!,
                              caption: `${t(label)}${isDemoPhotoSrc(photo) ? ` · ${t("演示样图")}` : ""}`,
                            },
                          ]}
                          thumbClassName="h-12 w-16"
                          downloadPrefix={`${site.id}-${key}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <p className="text-[11.5px] text-slate-400">
                {t("证件仅演示资料登记状态，避免填写真实身份资料。")}
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader
              title={t("安装排期")}
              actions={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    navigate("warehouse", job.installDate ? { date: job.installDate } : {})
                  }
                >
                  {t("查看当天备货")}
                </Button>
              }
            />
            <dl className="grid grid-cols-2 gap-3 p-4 text-[13px]">
              <div>
                <dt className="text-xs text-slate-500">{t("安装大队")}</dt>
                <dd className="mt-0.5 text-slate-900">{t(job.team || "待安排")}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("计划安装日期")}</dt>
                <dd className="tabular-nums mt-0.5 text-slate-900">{job.installDate || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("物料套件")}</dt>
                <dd className="mt-0.5 text-slate-900">{t(kit?.name || "") || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">{t("实际出库")}</dt>
                <dd className="tabular-nums mt-0.5 text-slate-900">
                  {issueMove?.date || t("待出库")}
                </dd>
              </div>
            </dl>
          </Card>

          <Card>
            <CardHeader title={t("7 年运维服务期")} />
            <div className="p-4">
              {site.service ? (
                <div className="space-y-2 text-[13px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone={svc.shade}>{t(svc.label)}</Badge>
                    <span className="font-semibold text-slate-900">
                      {formatRemainingTerm(svc.remaining, t, fmt)}
                    </span>
                  </div>
                  <div className="tabular-nums text-xs text-slate-500">
                    {site.service.start} ~ {site.service.end}
                  </div>
                </div>
              ) : (
                <EmptyState
                  message={t("并网审核通过后，从施工页发起运维移交。")}
                  className="py-4"
                />
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};
