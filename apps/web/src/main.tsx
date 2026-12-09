import { createRoot } from "react-dom/client";
import { lazy, type ReactNode } from "react";
import { App } from "./App";
import { isWindows } from "./native";
import { ScreenLoader } from "./ScreenLoader";
import { ConfirmationProvider } from "./Confirmation";
import { ThemeProvider } from "./theme/ThemeProvider";
import { WindowTitlebar } from "./WindowTitlebar";
import { installImageStore } from "@foxytail/features";
import { indexedImageStore } from "./imageStore";
import "@fontsource-variable/inter";
import "./style.css";
import "./interface.css";
const InvitationLink = lazy(() =>
  import("./InvitationLink").then(({ InvitationLink }) => ({ default: InvitationLink })),
);
const Authorize = lazy(() =>
  import("./auth/Authorize").then(({ Authorize }) => ({ default: Authorize })),
);
const Recovery = lazy(() =>
  import("./auth/Recovery").then(({ Recovery }) => ({ default: Recovery })),
);
const browserPages: Record<string, ReactNode> = {
  "/pair": <InvitationLink />,
  "/authorize": <Authorize />,
  "/recover": <Recovery />,
};
const browserPage = isWindows() ? undefined : browserPages[window.location.pathname];
installImageStore(indexedImageStore());
if (isWindows()) {
  document.addEventListener("contextmenu", (event) => {
    const editable =
      event.target instanceof Element &&
      event.target.closest("input, textarea, [contenteditable]:not([contenteditable='false'])");
    if (!editable && document.getSelection()?.isCollapsed !== false) event.preventDefault();
  });
}
createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    {browserPage ? (
      <ScreenLoader>{browserPage}</ScreenLoader>
    ) : (
      <ConfirmationProvider>
        {isWindows() ? (
          <div className="desktop-window">
            <WindowTitlebar title="Foxytail" />
            <App />
          </div>
        ) : (
          <App />
        )}
      </ConfirmationProvider>
    )}
  </ThemeProvider>,
);
