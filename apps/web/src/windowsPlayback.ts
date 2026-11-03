export interface NativeSnapshot {
  position: number | null;
  duration: number | null;
  paused: boolean;
  hardware_decoder: string | null;
  ended: boolean;
}

export type NativeInvoke = <T>(command: string, args: Record<string, unknown>) => Promise<T>;

type Startup =
  | { engine: "native"; snapshot: NativeSnapshot }
  | { engine: "html"; reason: string }
  | null;

export async function startWindowsPlayback(
  invoke: NativeInvoke,
  source: { origin: string; mediaUrl: string; sessionId: string; position: number },
  cancelled: () => boolean,
): Promise<Startup> {
  let failure: unknown;
  try {
    await invoke("load_player", {
      origin: source.origin,
      mediaUrl: source.mediaUrl,
      sessionId: source.sessionId,
    });
    const deadline = performance.now() + 15_000;
    while (!cancelled() && performance.now() < deadline) {
      let state: NativeSnapshot | null = null;
      try {
        state = await invoke<NativeSnapshot>("player_snapshot", { sessionId: source.sessionId });
      } catch (error) {
        failure = error;
      }
      if (state?.duration && Number.isFinite(state.duration) && state.duration > 0) {
        if (source.position > 0)
          await invoke("control_player", {
            action: "seek",
            position: source.position,
            sessionId: source.sessionId,
          });
        if (!cancelled()) return { engine: "native", snapshot: state };
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    failure ??= new Error("Native playback did not start.");
  } catch (error) {
    failure = error;
  }
  await invoke("control_player", { action: "stop", sessionId: source.sessionId });
  if (cancelled()) return null;
  return {
    engine: "html",
    reason: failure instanceof Error ? failure.message : String(failure),
  };
}
