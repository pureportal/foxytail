/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly DEV_SERVER_ORIGIN: string;
  readonly FOXYTAIL_CHANNEL: "web" | "msstore";
}

interface HTMLMediaElement {
  captureStream(): MediaStream;
}
