import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "./native";
import { Icon } from "./Icon";
import "./window-titlebar.css";

export function WindowTitlebar({
  title,
  children,
  controls = true,
}: {
  title: ReactNode;
  children?: ReactNode;
  controls?: boolean;
}) {
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!controls) return;
    let disposed = false;
    const update = async () => {
      try {
        const maximized = await invoke<boolean>("plugin:window|is_maximized", { label: "main" });
        if (!disposed) setMaximized(maximized);
      } catch {
        if (!disposed) setError("Window state could not be read. Try the window controls again.");
      }
    };
    void update();
    window.addEventListener("resize", update);
    return () => {
      disposed = true;
      window.removeEventListener("resize", update);
    };
  }, [controls]);
  async function control(action: "minimize" | "toggle_maximize" | "close" | "start_dragging") {
    setError("");
    try {
      await invoke(`plugin:window|${action}`, { label: "main" });
      if (action === "toggle_maximize")
        setMaximized(await invoke<boolean>("plugin:window|is_maximized", { label: "main" }));
    } catch {
      setError("Window action failed. Try again.");
    }
  }
  return (
    <div className="window-titlebar">
      <div
        className="window-title"
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          void control(event.detail === 2 ? "toggle_maximize" : "start_dragging");
        }}
      >
        {title}
      </div>
      {children}
      {controls && (
        <div className="window-controls" role="group" aria-label="Window controls">
          <button aria-label="Minimize window" onClick={() => void control("minimize")}>
            <Icon name="minimize" />
          </button>
          <button
            aria-label={maximized ? "Restore window" : "Maximize window"}
            onClick={() => void control("toggle_maximize")}
          >
            <Icon name={maximized ? "restore" : "maximize"} />
          </button>
          <button
            className="window-close"
            aria-label="Close window"
            onClick={() => void control("close")}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {error && (
        <div className="window-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
