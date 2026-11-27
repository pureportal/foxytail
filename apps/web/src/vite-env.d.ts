/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly DEV_SERVER_ORIGIN: string;
}

interface HTMLMediaElement {
  captureStream(): MediaStream;
}
