import type { Capabilities, PlaybackSession } from "@foxytail/contracts";
export interface PlaybackEngine {
  capabilities(): Promise<Capabilities>;
  load(session: PlaybackSession): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  seek(position: number): void;
  destroy(): Promise<void>;
}
