import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { Layout } from "./components/Layout.jsx";
import { ToastContainer } from "./components/ToastContainer.jsx";
import { AppProvider } from "./context/AppContext.jsx";
import { useApp } from "./context/appContextObj.js";
import { BackupPage } from "./pages/BackupPage.jsx";
import { BonPage } from "./pages/BonPage.jsx";
import { DashboardPage } from "./pages/DashboardPage.jsx";
import { MutasiPage } from "./pages/MutasiPage.jsx";
import { NomorPage } from "./pages/NomorPage.jsx";
import { TransaksiPage } from "./pages/TransaksiPage.jsx";

function ActiveView() {
  const { activeTab } = useApp();

  switch (activeTab) {
    case "dashboard":
      return <DashboardPage />;
    case "transaksi":
      return <TransaksiPage />;
    case "mutasi":
      return <MutasiPage />;
    case "bon":
      return <BonPage />;
    case "nomor":
      return <NomorPage />;
    case "backup":
      return <BackupPage />;
    default:
      return <DashboardPage />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Layout>
          <ActiveView />
        </Layout>
        <ToastContainer />
      </AppProvider>
    </ErrorBoundary>
  );
}
