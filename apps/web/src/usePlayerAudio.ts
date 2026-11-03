import { useEffect, useRef, type RefObject } from "react";

type AudioGraph = {
  context: AudioContext;
  source: MediaElementAudioSourceNode;
  compressor: DynamicsCompressorNode;
  makeup: GainNode;
  boost: GainNode;
};

function connect(graph: AudioGraph, night: boolean) {
  graph.source.disconnect();
  graph.compressor.disconnect();
  graph.makeup.disconnect();
  if (night) {
    graph.source.connect(graph.compressor);
    graph.compressor.connect(graph.makeup);
    graph.makeup.connect(graph.boost);
  } else graph.source.connect(graph.boost);
}

function createGraph(media: HTMLMediaElement): AudioGraph {
  const context = new AudioContext();
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -30;
  compressor.knee.value = 24;
  compressor.ratio.value = 8;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  const makeup = context.createGain();
  makeup.gain.value = 1.6;
  const boost = context.createGain();
  boost.connect(context.destination);
  return { context, compressor, makeup, boost, source: context.createMediaElementSource(media) };
}

export function usePlayerAudio(
  element: RefObject<HTMLMediaElement | null>,
  night: boolean,
  boost: number,
  onError: (error: unknown) => void,
) {
  const graph = useRef<AudioGraph | null>(null);
  useEffect(() => {
    const media = element.current;
    if (!media || (!night && boost === 100 && !graph.current)) return;
    graph.current ??= createGraph(media);
    const active = graph.current;
    connect(active, night);
    active.boost.gain.value = boost / 100;
    const resume = () => void active.context.resume().catch(onError);
    resume();
    media.addEventListener("play", resume);
    return () => media.removeEventListener("play", resume);
  }, [element, night, boost, onError]);
  useEffect(
    () => () => {
      const active = graph.current;
      graph.current = null;
      if (active) void active.context.close();
    },
    [],
  );
}
