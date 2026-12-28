export type UpdatePhase =
  | "idle"
  | "checking"
  | "current"
  | "downloading"
  | "ready"
  | "installing"
  | "error";
export type WindowsUpdateState = {
  phase: UpdatePhase;
  version: string | null;
  required: boolean;
  error: string | null;
};
type UpdateActions = {
  check(): Promise<string | null>;
  download(): Promise<void>;
  install(): Promise<void>;
};

const checkInterval = 5 * 60_000;
const retryInterval = 15 * 60_000;
const nothingFound = { version: null, required: false, error: null };

function exceedsMinor(available: string, installed: string) {
  const [major = 0, minor = 0] = available.split(".").map(Number);
  const [installedMajor = 0, installedMinor = 0] = installed.split(".").map(Number);
  return major > installedMajor || (major === installedMajor && minor > installedMinor);
}

export class WindowsUpdateController {
  private state: WindowsUpdateState = { phase: "idle", ...nothingFound };
  private listeners = new Set<() => void>();
  private disposed = false;
  private nextCheck = 0;
  private installed: string;
  private actions: UpdateActions;
  constructor(installed: string, actions: UpdateActions) {
    this.installed = installed;
    this.actions = actions;
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(state: WindowsUpdateState) {
    if (this.disposed) return;
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }
  private fail(error: unknown) {
    this.publish({
      ...this.state,
      phase: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
  dispose() {
    this.disposed = true;
    this.listeners.clear();
  }
  async check(manual = false, now = Date.now()) {
    if (
      this.disposed ||
      ["checking", "downloading", "installing", "ready"].includes(this.state.phase) ||
      (!manual && now < this.nextCheck)
    )
      return;
    this.publish({ ...this.state, phase: "checking", error: null });
    try {
      const version = await this.actions.check();
      if (this.disposed) return;
      this.nextCheck = now + checkInterval;
      if (!version) {
        this.publish({ phase: "current", ...nothingFound });
        return;
      }
      const required = exceedsMinor(version, this.installed);
      this.publish({ phase: "downloading", version, required, error: null });
      await this.actions.download();
      this.publish({ phase: "ready", version, required, error: null });
    } catch (error) {
      this.nextCheck = now + retryInterval;
      this.fail(error);
    }
  }
  async install() {
    if (this.disposed || this.state.phase !== "ready") return;
    this.publish({ ...this.state, phase: "installing", error: null });
    try {
      await this.actions.install();
    } catch (error) {
      this.fail(error);
    }
  }
}
