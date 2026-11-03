const shortcuts: readonly (readonly [string, string])[] = [
  ["Space / K", "Play or pause"],
  ["← / →", "Back or forward 10 seconds"],
  ["Shift + ← / →", "Back or forward 1 minute"],
  ["↑ / ↓", "Volume"],
  ["M", "Mute"],
  ["F", "Fullscreen"],
  ["C", "Subtitles on or off"],
  ["V", "Next subtitle track"],
  ["A", "Next audio track"],
  ["G / H", "Subtitles earlier or later"],
  ["[ / ]", "Previous or next subtitle line"],
  ["S", "Subtitle lines"],
  ["T", "Go to time"],
  ["Hold on video", "Play at 2× speed"],
  ["< / >", "Slower or faster"],
  [", / .", "Previous or next frame while paused"],
  ["0 – 9", "Jump to 0–90%"],
  ["N / P", "Next or previous in queue"],
  ["Z", "Picture fit"],
  ["B", "Set loop start, end, then clear"],
  ["I", "Stream info"],
  ["?", "These shortcuts"],
];

export function PlayerShortcuts() {
  return (
    <dl className="player-shortcuts">
      {shortcuts.map(([keys, action]) => (
        <div key={keys}>
          <dt>{keys}</dt>
          <dd>{action}</dd>
        </div>
      ))}
    </dl>
  );
}
