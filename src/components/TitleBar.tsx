import { useEffect, useState, useCallback, useMemo } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Shield, Minus, Square, Copy, X } from "lucide-react";

export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false);
  const appWindow = useMemo(() => {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  }, []);

  const syncMaximized = useCallback(async () => {
    if (!appWindow) return;
    try {
      setIsMaximized(await appWindow.isMaximized());
    } catch {
      /* ignore in dev */
    }
  }, [appWindow]);

  useEffect(() => {
    if (!appWindow) return;
    let disposed = false;
    syncMaximized();
    const unlistenPromise = appWindow
      .onResized(() => {
        if (!disposed) syncMaximized();
      })
      .catch(() => null);
    return () => {
      disposed = true;
      unlistenPromise.then((fn) => fn?.()).catch(() => {});
    };
  }, [appWindow, syncMaximized]);

  return (
    <header
      id="titlebar"
      data-tauri-drag-region
      className="flex items-center justify-between h-[36px] min-h-[36px] select-none
                 bg-bg-panel backdrop-blur-xl border-b border-border z-50"
    >
      {/* Left: Branding */}
      <div data-tauri-drag-region className="flex items-center gap-2.5 pl-3.5">
        <div className="relative flex items-center justify-center w-5 h-5">
          <Shield className="w-[18px] h-[18px] text-accent animate-pulse-glow" strokeWidth={2.2} />
          <div className="absolute inset-0 bg-accent/10 rounded-full blur-md" />
        </div>
        <span
          data-tauri-drag-region
          className="text-[12.5px] font-semibold tracking-[0.02em] text-text-primary"
        >
          AIO Troubleshooter
        </span>
      </div>

      {/* Right: Window Controls */}
      <div className="flex items-center h-full">
        <button
          id="titlebar-minimize"
          type="button"
          title="Minimize"
          onClick={() => appWindow?.minimize()}
          className="inline-flex items-center justify-center w-[46px] h-full
                     text-text-secondary hover:bg-surface-hover hover:text-text-primary
                     transition-colors duration-150"
          aria-label="Minimize"
        >
          <Minus className="w-3.5 h-3.5" strokeWidth={2} />
        </button>

        <button
          id="titlebar-maximize"
          type="button"
          title={isMaximized ? "Restore" : "Maximize"}
          onClick={() => appWindow?.toggleMaximize()}
          className="inline-flex items-center justify-center w-[46px] h-full
                     text-text-secondary hover:bg-surface-hover hover:text-text-primary
                     transition-colors duration-150"
          aria-label={isMaximized ? "Restore" : "Maximize"}
        >
          {isMaximized ? (
            <Copy className="w-3 h-3" strokeWidth={2} />
          ) : (
            <Square className="w-3 h-3" strokeWidth={2} />
          )}
        </button>

        <button
          id="titlebar-close"
          type="button"
          title="Close"
          onClick={() => appWindow?.close()}
          className="inline-flex items-center justify-center w-[46px] h-full
                     text-text-secondary hover:bg-[#c42b1c] hover:text-white
                     transition-colors duration-150"
          aria-label="Close"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
      </div>
    </header>
  );
}
