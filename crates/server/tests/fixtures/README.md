# Media fixtures

`synthetic.mp3` and `synthetic.webm` contain generated sine audio and a test pattern. They exercise real MP3/WebM decoding without requiring those encoders in the Linux test image.

Regenerate them with an independently licensed FFmpeg build that includes libmp3lame, libvpx-vp9 and libopus:

```sh
ffmpeg -hide_banner -loglevel error -f lavfi -i sine=frequency=440:duration=1 -c:a libmp3lame -b:a 128k synthetic.mp3
ffmpeg -hide_banner -loglevel error -f lavfi -i testsrc2=size=128x72:rate=24:duration=1 -f lavfi -i sine=frequency=440:duration=1 -c:v libvpx-vp9 -threads 2 -cpu-used 8 -b:v 100k -c:a libopus -b:a 64k synthetic.webm
```

Other format fixtures are generated in isolated temporary storage during the tests. Indirect-input cases use a controlled concat manifest beside their own generated media.
