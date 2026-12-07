import React, { useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  Database,
  FileText,
  Globe,
  HardHat,
  KeyRound,
  LayoutGrid,
  LogOut,
  Map as MapIcon,
  Repeat2,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  Users,
  Warehouse,
} from "lucide-react";
import { locales, useI18n } from "@/i18n";
import { phoneRoutes, useRouter, type PageName } from "@/router/hash-router";
import { apiFetch, useOps } from "@/store/ops-store";
import type { Language } from "@/types/ops";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { Dialog } from "@/components/ui/Dialog";
import { Callout, EmptyState } from "@/components/ui/Feedback";
import { FieldLabel, Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import {
  AssignModal,
  FieldWorkModal,
  ReasonModal,
  ReviewModal,
  TicketDrawer,
  TicketFormModal,
} from "./TicketModals";
import {
  EquipmentModal,
  PartModal,
  PlanModal,
  SiteFormModal,
  SiteImportModal,
  TemplateModal,
} from "./SiteAndAssetModals";
import {
  HandoffModal,
  ServiceTermModal,
  SkuModal,
  StageModal,
  StockIssueModal,
  StockReceiveModal,
  SurveyModal,
} from "./LifecycleModals";

export const AlertsModal: React.FC = () => {
  const { modal, closeModal, reminders } = useOps();
  const { t } = useI18n();
  const { navigateHref } = useRouter();
  const open = modal.type === "alerts";

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("运维提醒")}>
      {reminders.length === 0 ? (
        <EmptyState message={t("当前没有提醒")} />
      ) : (
        <div className="divide-y divide-slate-100">
          {reminders.slice(0, 30).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                closeModal();
                navigateHref(item.href);
              }}
              className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium text-slate-900">{t(item.label)}</div>
                <div className="truncate text-xs text-slate-500">{t(item.description)}</div>
              </div>
              <Badge tone={item.tone}>{t(item.badge)}</Badge>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
};

export const DemoInfoModal: React.FC = () => {
  const {
    modal,
    closeModal,
    currentUser,
    conflictBackups,
    hasConflictBackup,
    downloadConflictBackup,
    clearConflictBackup,
    resetWorkspace,
    showToast,
  } = useOps();
  const { lang, t, fmt } = useI18n();
  const [confirmBlank, setConfirmBlank] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const isAdmin = currentUser?.role === "admin";

  const handleResetBlank = async () => {
    setResetBusy(true);
    try {
      await resetWorkspace("blank");
      setConfirmBlank(false);
      closeModal();
    } catch (err) {
      showToast((err as Error).message || "重置工作区失败。");
    } finally {
      setResetBusy(false);
    }
  };

  const formatBackupTime = (ms: number) =>
    new Intl.DateTimeFormat(lang, {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(new Date(ms));

  return (
    <Dialog
      open={modal.type === "demo-info"}
      onOpenChange={(v) => {
        if (!v) {
          setConfirmBlank(false);
          closeModal();
        }
      }}
      title={t("数据与备份")}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <Callout>
          {t("初始站点和工单为虚构演示数据。登录后新建勘查、施工照片、库存与工单修改会自动压缩并同步至服务端，支持手机与电脑端共享查看。")}
        </Callout>

        {hasConflictBackup && (
          <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-amber-900">
                {t("检测到本机冲突备份")} ({fmt(conflictBackups.length)})
              </div>
              {conflictBackups.length > 1 && (
                <div className="flex items-center gap-1">
                  <Button variant="secondary" size="sm" onClick={() => downloadConflictBackup()}>
                    {t("导出全部")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => clearConflictBackup()}>
                    {t("全部清除")}
                  </Button>
                </div>
              )}
            </div>
            <p className="text-xs text-amber-800">
              {t("由于多端并发修改或管理员重置工作区，系统已按冲突事件逐条保留本机未上传的快照。可先下载核对后再逐条清理。")}
            </p>
            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
              {conflictBackups.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-amber-200/80 bg-white px-2.5 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="tabular-nums font-medium text-slate-900">
                      {formatBackupTime(entry.savedAt)}
                    </div>
                    <div className="truncate font-mono text-[11px] text-slate-500">
                      {entry.reason} · {t("{0} 个站点", fmt(entry.conflictedDb.sites?.length || 0))} /{" "}
                      {t("{0} 张工单", fmt(entry.conflictedDb.tickets?.length || 0))}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => downloadConflictBackup(entry.id)}
                    >
                      {t("下载")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => clearConflictBackup(entry.id)}
                    >
                      {t("删除")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-[13px]">
            <div className="font-semibold text-slate-900">{t("生产环境切换")}</div>
            <p className="text-xs text-slate-500">
              {t("如需清空初始演示数据并从空白台账开始正式录入，可将工作区重置为空白状态。")}
            </p>
            {!confirmBlank ? (
              <Button variant="secondary" size="sm" onClick={() => setConfirmBlank(true)}>
                {t("重置为空白工作区")}
              </Button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={resetBusy}
                  onClick={() => void handleResetBlank()}
                >
                  {t("确认清空演示数据")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmBlank(false)}>
                  {t("取消")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
};

export const ChangePasswordModal: React.FC = () => {
  const { modal, closeModal, showToast } = useOps();
  const { t } = useI18n();
  const open = modal.type === "change-password";
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (newPassword.length < 8) {
      setError(t("新密码长度需为 8 至 256 位。"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("两次输入的新密码不一致。"));
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch("api/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(t(data.message || "修改密码失败"));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      closeModal();
      showToast("密码已更新");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setCurrentPassword("");
          setNewPassword("");
          setConfirmPassword("");
          setError("");
          closeModal();
        }
      }}
      title={t("修改我的密码")}
      maxWidthClass="max-w-sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldLabel label={t("当前密码")} required>
          <Input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </FieldLabel>
        <FieldLabel label={t("新密码（至少 8 位）")} required>
          <Input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            minLength={8}
            maxLength={256}
            required
          />
        </FieldLabel>
        <FieldLabel label={t("确认新密码")} required>
          <Input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            minLength={8}
            maxLength={256}
            required
          />
        </FieldLabel>
        {error && <p className="text-[13px] font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
          <Button variant="secondary" onClick={closeModal}>
            {t("取消")}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            <KeyRound className="h-3.5 w-3.5" />
            {t("确认修改")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};

const allMenuLinks: { id: PageName; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: "overview", label: "运营总览", icon: LayoutGrid },
  { id: "sites", label: "站点档案", icon: Sun },
  { id: "tickets", label: "工单管理", icon: ClipboardList },
  { id: "plans", label: "巡检计划", icon: Repeat2 },
  { id: "build", label: "勘查与施工", icon: HardHat },
  { id: "warehouse", label: "仓库管理", icon: Warehouse },
  { id: "map", label: "运维地图", icon: MapIcon },
  { id: "dispatch", label: "人员调度", icon: CalendarDays },
  { id: "assets", label: "质保与备件", icon: ShieldCheck },
  { id: "reports", label: "运维报告", icon: TrendingUp },
  { id: "users", label: "账号管理", icon: Users },
  { id: "prd", label: "产品需求文档", icon: FileText },
];

export const MoreMenuModal: React.FC = () => {
  const { modal, closeModal, setModal, accountName, logout } = useOps();
  const { t, lang, setLang } = useI18n();
  const { phonePage, navigate } = useRouter();
  const open = modal.type === "more-menu";

  const links = allMenuLinks.filter((item) => !phonePage || phoneRoutes.has(item.id));

  return (
    <Dialog open={open} onOpenChange={(v) => !v && closeModal()} title={t("全部功能")} maxWidthClass="max-w-md">
      <div className="space-y-4">
        <Button
          variant="subtle"
          className="w-full justify-start"
          onClick={() => setModal({ type: "global-search" })}
        >
          <Search className="h-4 w-4" />
          {t("搜索站点或工单")}
        </Button>

        <div className="grid grid-cols-2 gap-2">
          {links.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant="secondary"
              className="justify-start"
              onClick={() => {
                closeModal();
                navigate(id);
              }}
            >
              <Icon className="h-4 w-4 text-slate-500" />
              <span className="truncate">{t(label)}</span>
            </Button>
          ))}
        </div>

        <div className="space-y-3 border-t border-slate-100 pt-3">
          {phonePage && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">{t("界面语言")}</span>
              <Select
                value={lang}
                onValueChange={(v) => setLang(v as Language)}
                ariaLabel={t("界面语言")}
                prefixIcon={<Globe className="h-3.5 w-3.5 text-slate-400" />}
                options={Object.entries(locales).map(([code, item]) => ({
                  value: code,
                  label: item.label,
                }))}
              />
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => setModal({ type: "alerts" })}>
              {t("运维提醒")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setModal({ type: "demo-info" })}>
              <Database className="h-3.5 w-3.5" />
              {t("演示数据")}
            </Button>
            {accountName && (
              <Button variant="danger" size="sm" onClick={() => logout(phonePage)}>
                <LogOut className="h-3.5 w-3.5" />
                {t("退出登录")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
};

export const ModalHost: React.FC = () => (
  <>
    <CommandPalette />
    <AlertsModal />
    <DemoInfoModal />
    <ChangePasswordModal />
    <MoreMenuModal />
    <TicketDrawer />
    <TicketFormModal />
    <AssignModal />
    <FieldWorkModal />
    <ReviewModal />
    <ReasonModal />
    <SiteFormModal />
    <SiteImportModal />
    <EquipmentModal />
    <PartModal />
    <PlanModal />
    <TemplateModal />
    <SurveyModal />
    <StageModal />
    <HandoffModal />
    <ServiceTermModal />
    <SkuModal />
    <StockReceiveModal />
    <StockIssueModal />
  </>
);
