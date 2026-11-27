import assert from "node:assert/strict";
import test from "node:test";
import { capabilities } from "../apps/web/src/playbackCapabilities.ts";

function useDecoder(smooth: (contentType: string) => boolean) {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      mediaCapabilities: {
        decodingInfo: async ({ video }: { video: { contentType: string } }) => ({
          supported: true,
          smooth: smooth(video.contentType),
          powerEfficient: true,
        }),
      },
    },
  });
}

const media = { canPlayType: () => "probably" } as unknown as HTMLMediaElement;

test("H.264 stays offered when the browser has learned it is not smooth", async () => {
  useDecoder((contentType) => !contentType.includes("avc1"));
  const { supported } = await capabilities(media);
  assert.deepEqual(supported.video_codecs, ["h264", "hevc", "vp9", "av1"]);
});

test("other codecs that are not smooth are left to the server to convert", async () => {
  useDecoder((contentType) => !contentType.includes("hvc1"));
  const { supported } = await capabilities(media);
  assert.deepEqual(supported.video_codecs, ["h264", "vp9", "av1"]);
});
