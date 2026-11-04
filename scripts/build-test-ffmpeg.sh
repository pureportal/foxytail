#!/usr/bin/env bash
set -euo pipefail
prefix=${1:?Supply the test binary directory}
work=$(mktemp -d)
cleanup() {
  rm -rf -- "$work"
}
trap cleanup EXIT
curl --fail --location --retry 3 --output "$work/ffmpeg.tar.xz" https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz
printf '%s  %s\n' 8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e "$work/ffmpeg.tar.xz" | sha256sum --check --status
mkdir "$work/source"
tar --extract --file "$work/ffmpeg.tar.xz" --strip-components=1 --directory "$work/source"
cd "$work/source"
./configure --prefix="$prefix" --disable-debug --disable-doc --enable-gpl --enable-libx264 --enable-libopenh264 --enable-libzimg --enable-vaapi --enable-libvpl
make -j2
make install
install -Dm644 COPYING.GPLv2 "$prefix/share/licenses/ffmpeg-test/COPYING.GPLv2"
install -Dm644 COPYING.GPLv3 "$prefix/share/licenses/ffmpeg-test/COPYING.GPLv3"
"$prefix/bin/ffmpeg" -version
"$prefix/bin/ffprobe" -version
