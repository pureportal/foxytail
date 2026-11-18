export function watchCues(video: HTMLMediaElement, show: (cues: VTTCue[]) => void) {
  const tracks = new Set<TextTrack>();
  let displayed: VTTCue[] = [];
  const update = () => {
    const current = Array.from(video.textTracks);
    for (const track of tracks) {
      if (!current.includes(track)) {
        track.removeEventListener("cuechange", update);
        tracks.delete(track);
      }
    }
    for (const track of current) {
      if (!tracks.has(track)) {
        tracks.add(track);
        track.addEventListener("cuechange", update);
      }
    }
    const time = video.currentTime;
    const cues = current
      .filter((track) => track.kind === "subtitles" && track.mode === "hidden")
      .flatMap((track) => Array.from(track.cues ?? []))
      .filter(
        (cue): cue is VTTCue =>
          cue instanceof VTTCue && cue.startTime <= time && time < cue.endTime,
      );
    if (cues.length === displayed.length && cues.every((cue, index) => cue === displayed[index]))
      return;
    displayed = cues;
    show(cues);
  };
  const events = ["seeked", "timeupdate", "emptied"];
  for (const event of events) video.addEventListener(event, update);
  video.textTracks.addEventListener("addtrack", update);
  video.textTracks.addEventListener("removetrack", update);
  update();
  return {
    update,
    stop() {
      for (const event of events) video.removeEventListener(event, update);
      video.textTracks.removeEventListener("addtrack", update);
      video.textTracks.removeEventListener("removetrack", update);
      for (const track of tracks) track.removeEventListener("cuechange", update);
    },
  };
}

export function renderCues(container: HTMLElement, cues: VTTCue[]) {
  container.replaceChildren(
    ...cues.map((cue) => {
      const caption = container.ownerDocument.createElement("span");
      caption.append(cue.getCueAsHTML());
      return caption;
    }),
  );
}
