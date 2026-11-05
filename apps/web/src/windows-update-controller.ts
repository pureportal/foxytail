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
  error: string | null;
};
type UpdateActions = {
  check(): Promise<string | null>;
  download(): Promise<void>;
  install(): Promise<void>;
};

export class WindowsUpdateController {
  private state: WindowsUpdateState = { phase: "idle", version: null, error: null };
  private listeners = new Set<() => void>();
  private disposed = false;
  private nextCheck = 0;
  private actions: UpdateActions;
  constructor(actions: UpdateActions) {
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
    this.publish({ phase: "checking", version: null, error: null });
    try {
      const version = await this.actions.check();
      if (this.disposed) return;
      this.nextCheck = now + 6 * 60 * 60_000;
      if (!version) {
        this.publish({ phase: "current", version: null, error: null });
        return;
      }
      this.publish({ phase: "downloading", version, error: null });
      await this.actions.download();
      this.publish({ phase: "ready", version, error: null });
    } catch (error) {
      this.nextCheck = now + 15 * 60_000;
      this.publish({
        phase: "error",
        version: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  async install() {
    if (this.disposed || this.state.phase !== "ready") return;
    this.publish({ ...this.state, phase: "installing", error: null });
    try {
      await this.actions.install();
    } catch (error) {
      this.publish({
        phase: "error",
        version: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
