import React from "react";
import {
  CalendarDays,
  ClipboardList,
  Database,
  FileText,
  Globe,
  HardHat,
  LayoutGrid,
  LogOut,
  Map as MapIcon,
  Repeat2,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  Warehouse,
} from "lucide-react";
import { locales, useI18n } from "@/i18n";
import { phoneRoutes, useRouter, type PageName } from "@/router/hash-router";
import { useOps } from "@/store/ops-store";
import type { Language } from "@/types/ops";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CommandPalette } from "@/components/ui/CommandPalette";
import { Dialog } from "@/components/ui/Dialog";
import { Callout, EmptyState } from "@/components/ui/Feedback";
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
  const { modal, closeModal } = useOps();
  const { t } = useI18n();
  return (
    <Dialog open={modal.type === "demo-info"} onOpenChange={(v) => !v && closeModal()} title={t("演示数据")} maxWidthClass="max-w-md">
      <Callout>
        {t("站点和工单为虚构数据。你录入的内容仅保存在当前浏览器，每位访客都可独立试用。")}
      </Callout>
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
