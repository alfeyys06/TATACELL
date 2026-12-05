import { Component } from "react";
import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import { clearLocalCache } from "../db/localDb.js";

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, resetting: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetLocalCache = async () => {
    if (this.state.resetting) return;
    this.setState({ resetting: true });
    try {
      await clearLocalCache();
    } catch {
      // Ignore IndexedDB error and reload anyway
    } finally {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-[#faf8ff] via-[#f3efff] to-[#eef2ff]">
        <div className="glass-card max-w-md w-full p-5 space-y-4 text-center">
          <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-slate-800">
              Terjadi Gangguan Tampilan
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Data Anda di Supabase Cloud tetap aman. Muat ulang halaman atau
              reset cache lokal browser jika tampilan belum pulih.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-primary flex-1"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Muat Ulang Halaman
            </button>
            <button
              type="button"
              onClick={this.handleResetLocalCache}
              disabled={this.state.resetting}
              className="btn-secondary flex-1"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              {this.state.resetting ? "Mereset..." : "Reset Cache Lokal"}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
