import { useState } from "react";
import { AuthGate } from "./components/AuthGate.jsx";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { Layout } from "./components/Layout.jsx";
import { ToastContainer } from "./components/ToastContainer.jsx";
import { AppProvider } from "./context/AppContext.jsx";
import { useApp } from "./context/appContextObj.js";
import { BackupPage } from "./pages/BackupPage.jsx";
import { BonPage } from "./pages/BonPage.jsx";
import { DashboardPage } from "./pages/DashboardPage.jsx";
import { KeuanganPage } from "./pages/KeuanganPage.jsx";
import { NomorPage } from "./pages/NomorPage.jsx";
import { PengeluaranPage } from "./pages/PengeluaranPage.jsx";
import { TransaksiPage } from "./pages/TransaksiPage.jsx";

function ActiveView() {
  const { activeTab, setActiveTab } = useApp();
  const [navIntent, setNavIntent] = useState({ tab: "", mode: "", seq: 0 });

  const navigateWithMode = (tab, mode = "") => {
    setNavIntent((prev) => ({ tab, mode, seq: prev.seq + 1 }));
    setActiveTab(tab);
  };

  switch (activeTab) {
    case "dashboard":
      return <DashboardPage onNavigate={navigateWithMode} />;
    case "transaksi":
      return <TransaksiPage />;
    case "keuangan":
      return <KeuanganPage />;
    case "pengeluaran":
      return (
        <PengeluaranPage
          key={`pengeluaran-${navIntent.tab === "pengeluaran" ? navIntent.seq : 0}`}
          initialMode={navIntent.tab === "pengeluaran" ? navIntent.mode : ""}
        />
      );
    case "bon":
      return (
        <BonPage key={`bon-${navIntent.tab === "bon" ? navIntent.seq : 0}`} />
      );
    case "nomor":
      return <NomorPage />;
    case "backup":
      return <BackupPage />;
    default:
      return <DashboardPage onNavigate={navigateWithMode} />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthGate>
        {({ authUser, onLogout }) => (
          <AppProvider authUser={authUser} onLogout={onLogout}>
            <Layout>
              <ActiveView />
            </Layout>
            <ToastContainer />
          </AppProvider>
        )}
      </AuthGate>
    </ErrorBoundary>
  );
}
