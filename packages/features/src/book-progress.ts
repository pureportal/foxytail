import { ApiError, type Api } from "@foxytail/sdk";
import type { BookProgress, BookProgressInput } from "@foxytail/contracts";
import { saveBookProgress } from "./books.ts";

const saveDelayMs = 1500;
const retryDelayMs = 10_000;

function transient(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof ApiError && (error.status >= 500 || error.status === 429))
  );
}

export class BookProgressSaver {
  private readonly api: Api;
  private readonly book: string;
  private readonly saved: (progress: BookProgress) => void;
  private readonly failed: (error: unknown) => void;
  private pending: BookProgressInput | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private saving = false;
  private closed = false;

  constructor(
    api: Api,
    book: string,
    saved: (progress: BookProgress) => void,
    failed: (error: unknown) => void,
  ) {
    this.api = api;
    this.book = book;
    this.saved = saved;
    this.failed = failed;
  }

  queue(progress: BookProgressInput) {
    this.pending = progress;
    this.schedule(saveDelayMs);
  }

  flush() {
    clearTimeout(this.timer);
    const next = this.pending;
    if (!next || this.saving) return;
    this.pending = null;
    this.saving = true;
    saveBookProgress(this.api, this.book, next).then(
      (progress) => {
        this.saving = false;
        this.saved(progress);
        this.flush();
      },
      (error: unknown) => {
        this.saving = false;
        if (transient(error) && !this.closed) {
          this.pending ??= next;
          this.schedule(retryDelayMs);
          return;
        }
        this.failed(error);
        this.flush();
      },
    );
  }

  close() {
    this.closed = true;
    this.flush();
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), delay);
  }
}
