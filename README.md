# Framefold 60

A free, browser-local website for inspecting videos and applying a duration metadata patch to MP4 clips. It also offers standard fast-start preparation. Common browser-decodable formats can be converted to H.264/AAC MP4 at 60 fps before the duration patch. There is no video upload endpoint, analytics, TikTok login, or paid service.

The site provides a manual path to TikTok Studio. Direct posting is unavailable without an approved TikTok developer app and each user's authorization. The site never asks for TikTok passwords.

## Duration patch

The method was identified by comparing the owner's `1027(1).mp4` with `1027(1)_compressbase.mp4`. The treated file was exactly 59 bytes larger. Its entire `mdat` box and all video and audio track boxes were byte-identical to the original. The differences were:

- The version 0 `mvhd` movie header became version 1 with a 64-bit duration of `0xffffffffffffffff` (+12 bytes).
- An iTunes-style `©cmt` comment containing `Patched by Compressbase` was added (+47 bytes).

The browser patch reproduced the supplied treated file byte for byte. The output retained 4,404 real H.264 frames at 1920×1080 and 60 fps, with AAC audio, and passed a full FFmpeg decode check. This verifies the file transformation, not TikTok's published playback quality. The unusual movie duration may be rejected by some players or upload services.

The patch accepts standard, unfragmented MP4 with one `moov`, one `mdat`, and a version 0 movie header. It reads at most 64 MB of MP4 metadata into memory and keeps media as file slices. When `moov` is before `mdat`, it preserves media offsets by converting that original `moov` to a same-size `free` box and appending the patched `moov` at the end. This layout passed a full decode check on the test fixture. The source limit is 2 GB.

## Conversion and standard mode

Browser conversion uses Mediabunny 1.62.1 and WebCodecs. It requires a supported source codec, a recent browser, and enough local memory; source files are limited to 250 MB. The output is checked for H.264, 59–60.1 fps, and unchanged dimensions before the duration patch runs. A source below 60 fps gains repeated frames, not new motion detail. A free FFmpeg command is displayed when browser conversion is unavailable or unsuitable. No browser supports every codec or container.

Standard mode checks or moves MP4 metadata to the front without modifying video or audio samples. It does not apply the duration patch.

The site cannot force TikTok to preserve bitrate, resolution, or frame rate. Compare a download of the published post with the source to verify the result. See [AUDIT.md](AUDIT.md) for evidence and limits.

## Local use and tests

Run `npm ci`, `npm run build`, and `npm test`, then serve `dist/` over HTTP, for example with `python -m http.server 8000 -d dist`. Browser workers require an HTTP origin.

Browser conversion bundles [Mediabunny 1.62.1](https://github.com/Vanilagy/mediabunny), licensed under MPL-2.0. Its license is included at `dist/mediabunny-LICENSE.txt`; exact dependency versions are in `package-lock.json`.
