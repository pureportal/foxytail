import { createRoot } from "react-dom/client";
import { lazy } from "react";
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
installImageStore(indexedImageStore());
createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    {!isWindows() && window.location.pathname === "/pair" ? (
      <ScreenLoader>
        <InvitationLink />
      </ScreenLoader>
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
