import React from "react";
import { I18nProvider } from "@/i18n";
import { RouterProvider, useRouter } from "@/router/hash-router";
import { getAccountName, OpsProvider, useOps } from "@/store/ops-store";
import { canViewPage, homePage } from "@/lib/access";
import { DesktopShell } from "@/components/layout/DesktopShell";
import { MobileShell } from "@/components/layout/MobileShell";
import { ModalHost } from "@/components/modals/SystemModals";
import { Toaster } from "@/components/ui/Feedback";
import { OverviewPage } from "@/pages/OverviewPage";
import { TicketsPage } from "@/pages/TicketsPage";
import { TicketDetailPage } from "@/pages/TicketDetailPage";
import { SitesPage } from "@/pages/SitesPage";
import { SiteDetailPage } from "@/pages/SiteDetailPage";
import { MapPage } from "@/pages/MapPage";
import { BuildPage } from "@/pages/BuildPage";
import { BuildJobDetailPage } from "@/pages/BuildJobDetailPage";
import { WarehousePage } from "@/pages/WarehousePage";
import { PlansPage } from "@/pages/PlansPage";
import { DispatchPage } from "@/pages/DispatchPage";
import { AssetsPage } from "@/pages/AssetsPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { UsersPage } from "@/pages/UsersPage";
import { PrdPage } from "@/pages/PrdPage";
import { FieldMobilePage } from "@/pages/FieldMobilePage";

const PageView: React.FC = () => {
  const { page, phonePage, navigate } = useRouter();
  const { currentUser } = useOps();
  const role = currentUser?.role;
  const allowed = canViewPage(role, page);
  React.useEffect(() => {
    if (!allowed) navigate(homePage(role, phonePage));
  }, [allowed, navigate, phonePage, role]);
  if (!allowed) return null;
  switch (page) {
    case "overview":
      return <OverviewPage />;
    case "tickets":
      return <TicketsPage />;
    case "ticket":
      return <TicketDetailPage />;
    case "sites":
      return <SitesPage />;
    case "site":
      return <SiteDetailPage />;
    case "map":
      return <MapPage />;
    case "build":
      return <BuildPage />;
    case "buildjob":
      return <BuildJobDetailPage />;
    case "warehouse":
      return <WarehousePage />;
    case "plans":
      return <PlansPage />;
    case "dispatch":
      return <DispatchPage />;
    case "assets":
      return <AssetsPage />;
    case "reports":
      return <ReportsPage />;
    case "users":
      return <UsersPage />;
    case "prd":
      return <PrdPage />;
    case "field":
      return <FieldMobilePage />;
    default:
      return <OverviewPage />;
  }
};

export const App: React.FC<{ phonePage: boolean }> = ({ phonePage }) => {
  const accountName = getAccountName();

  return (
    <I18nProvider phonePage={phonePage}>
      <RouterProvider phonePage={phonePage} accountName={accountName}>
        <OpsProvider phonePage={phonePage}>
          {phonePage ? (
            <MobileShell>
              <PageView />
            </MobileShell>
          ) : (
            <DesktopShell>
              <PageView />
            </DesktopShell>
          )}
          <ModalHost />
          <Toaster />
        </OpsProvider>
      </RouterProvider>
    </I18nProvider>
  );
};
