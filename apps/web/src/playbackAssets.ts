export const subtitlePreparationLimit = 30 * 60_000;

export async function waitForPlaybackAsset(
  url: string,
  signal: AbortSignal,
  limit = 60_000,
): Promise<void> {
  const deadline = performance.now() + limit;
  while (!signal.aborted) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "HEAD",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(Math.max(1, Math.ceil(deadline - performance.now()))),
        ]),
      });
    } catch {
      signal.throwIfAborted();
      throw new Error("The stream could not be prepared. Close the player and try again.");
    }
    if (response.ok) return;
    if (response.status !== 503 || performance.now() >= deadline)
      throw new Error("Playback preparation failed. Close the player and try again.");
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, 500);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  signal.throwIfAborted();
}
