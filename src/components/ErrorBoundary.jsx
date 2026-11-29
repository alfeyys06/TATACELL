import { Component } from "react";
import { AlertTriangle, Copy, RefreshCw, Trash2 } from "lucide-react";
import { clearLocalCache } from "../db/localDb.js";

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, copied: false };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error("ErrorBoundary caught:", error, info);
  }

  handleCopy = async () => {
    try {
      const msg = `${this.state.error?.name || "Error"}: ${this.state.error?.message || ""}\n${this.state.error?.stack || ""}`;
      await navigator.clipboard.writeText(msg);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2500);
    } catch {
      // Clipboard might be blocked
    }
  };

  handleResetCache = async () => {
    await clearLocalCache();
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="glass-card max-w-lg w-full p-6 sm:p-8 animate-scale-in">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-800">
                Terjadi Kesalahan Aplikasi
              </h1>
              <p className="text-sm text-slate-500">
                Tampilan mengalami gangguan tak terduga.
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-900/5 border border-slate-200/80 p-3.5 mb-5">
            <p className="text-xs font-mono text-rose-700 break-words">
              {this.state.error?.message || "Unknown runtime error"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary flex-1"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Muat Ulang
            </button>
            <button
              type="button"
              onClick={this.handleCopy}
              className="btn-secondary"
            >
              <Copy className="w-4 h-4" aria-hidden="true" />
              {this.state.copied ? "Tersalin" : "Copy Detail"}
            </button>
            <button
              type="button"
              onClick={this.handleResetCache}
              className="btn-secondary text-rose-600"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Reset Cache Lokal
            </button>
          </div>
        </div>
      </div>
    );
  }
}
