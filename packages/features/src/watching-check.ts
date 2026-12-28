const unattendedEpisodes = 3;
const unattendedMilliseconds = 90 * 60_000;

export class WatchingCheck {
  private episodes = 0;
  private lastInput: number;
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
    this.lastInput = now();
  }

  attended() {
    this.episodes = 0;
    this.lastInput = this.now();
  }

  episodeEnded(): boolean {
    this.episodes++;
    return (
      this.episodes >= unattendedEpisodes && this.now() - this.lastInput >= unattendedMilliseconds
    );
  }
}
