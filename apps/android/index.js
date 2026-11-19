import "react-native-url-polyfill/auto";
import "@formatjs/intl-getcanonicallocales/polyfill-force.js";
import "@formatjs/intl-locale/polyfill-force.js";
import "@formatjs/intl-displaynames/polyfill.js";
import "@formatjs/intl-displaynames/locale-data/en.js";
import { AppRegistry } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { App } from "./src/App";
import { DialogHost } from "./src/ConfirmDialog";
import { ThemeBackdrop } from "./src/ThemeBackdrop";
import { ThemeProvider } from "./src/ThemeProvider";

function Root() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ThemeBackdrop />
        <App />
        <DialogHost />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

AppRegistry.registerComponent("Foxytail", () => Root);
