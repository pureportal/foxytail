import "react-native-url-polyfill/auto";
import { AppRegistry } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { App } from "./src/App";
import { ThemeProvider } from "./src/ThemeProvider";

function Root() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

AppRegistry.registerComponent("Foxytail", () => Root);
