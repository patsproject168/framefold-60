# Framefold 60

A free static website that inspects local MP4 clips and offers a duration metadata patch, the experimental `tiktok-quality` ghost-frame transform, and standard fast-start preparation as separate options. It can convert common browser-decodable video formats to a 60 fps H.264 MP4 before applying ghost frames. There is no upload endpoint, account, TikTok integration, analytics, or paid service.

The site offers a manual upload path to TikTok Studio. A second, official TikTok Direct Post path is shown as unavailable until the owner registers a TikTok developer app and receives approval for Content Posting API scopes. The site does not request TikTok passwords or imply that direct posting is currently active. TikTok states that unaudited Direct Post clients are restricted to private posts.

## Limits

- Standard, unfragmented MP4 with one H.264 or H.265 video track and one `mdat` box
- 32-bit (`stco`) or 64-bit (`co64`) chunk offsets; version 0 or 1 media timing
- Inspection and lossless fast-start preparation: 2 GB, 200,000 video samples, and 64 MB of MP4 metadata in memory. Media bytes remain a file slice.
- Duration metadata patch: derived from a byte comparison of `1027(1).mp4` and `1027(1)_compressbase.mp4`. The latter was exactly 59 bytes larger. Its `mdat` box and all video/audio track boxes were byte-identical. The only differences were a version 1 `mvhd` with 64-bit duration `0xffffffffffffffff` (+12 bytes) and an iTunes-style `©cmt` comment containing `Patched by Compressbase` (+47 bytes). The browser patch reproduced the supplied file byte for byte and passed a full FFmpeg decode check. It changes no samples or real frame rate. For a fast-start MP4 with `moov` before `mdat`, it leaves the original `moov` bytes as a `free` box and appends the patched `moov` at the end so chunk offsets remain valid; that case passed an FFmpeg decode check on the test fixture. Other upload pipelines or players may reject the unusual movie duration. The supplied sample alone cannot prove TikTok preserved the published bitrate; that requires comparing a downloaded playback file.
- Ghost-frame transform: 2 GB source limit, standard unfragmented H.264 MP4 with 32-bit chunk offsets and version 0 media timing. It reads the metadata and first video sample into memory and keeps the remaining media as file slices. The browser worker ports the MIT-licensed Python transform at commit `5fc3907734a464c9c064233bfc3d341d8f4dbfdb`. It offers 2x, 5x, 10x, and 15x multipliers and the repository's metadata comment option, with the original 10x multiplier and comment as defaults. It never changes dimensions or re-encodes pictures. On a synthetic clip and a 1920x1080 landscape clip, output SHA-256 matched the Python tool byte for byte. The output fails strict FFmpeg decoding on the filler samples, so this is experimental and may fail in players or TikTok. The user's `jocky2.mp4` at 10x also matched the Python output byte for byte; TikTok left that post processing for over half an hour. A different multiplier is not known to fix publication.
- Browser conversion: 250 MB source limit, browser WebCodecs support, and enough local memory to hold the converted MP4. It uses Mediabunny 1.62.1 to read supported common video containers, then encode H.264/AAC at 60 fps. Video bitrate targets are 10, 20 (default), or 30 Mbps; actual bitrate varies with the video and encoder. A free FFmpeg command matching the selected target is shown when browser conversion is unavailable or unsuitable. No browser supports literally every video codec or container.
- The combined button for clips requiring conversion runs browser conversion first, checks that the result is H.264 at 59–60.1 fps with the original dimensions, and only then applies the ghost transform. If ghost processing fails, the verified 60 fps conversion remains downloadable with a clear error. A local browser test using a 640×360 120 fps H.264/AAC source produced a 640×360 60 fps ghost MP4 with 120 real frames and 1,200 declared samples.

The browser tool cannot create missing real frames from a clip below 60 fps or force TikTok playback quality. TikTok's [Media Transfer Guide](https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide) documents MP4 and H.264 as recommended, with an upload maximum of 60 fps. TikTok may still transcode valid uploads. See [AUDIT.md](AUDIT.md).

## Local use

Run `npm ci` and `npm run build`, then serve `dist/` over HTTP, for example `python -m http.server 8000 -d dist`, and open `http://localhost:8000`. Browser workers require an HTTP origin.

## Tests

`npm test` runs structural tests with generated H.264/AAC fixtures. The prepared non-fast-start fixture was also decoded with `ffmpeg -xerror` and probed to confirm the same 60 fps, frame count, and dimensions.

The browser conversion was tested with a generated 120 fps H.264/AAC clip. Its downloaded output probed as 60 fps with 120 frames in two seconds and passed strict FFmpeg decoding.

```text
ffmpeg -f lavfi -i testsrc2=size=360x640:rate=60 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 2 -c:v libx264 -pix_fmt yuv420p -c:a aac tests/fixture-tail.mp4
```

## Attribution

The repository [BastienGimbert/tiktok-quality](https://github.com/BastienGimbert/tiktok-quality), copyright (c) 2026 Bastien GIMBERT, MIT license, motivated the audit and the experimental browser port. Its license is included at `dist/tiktok-quality-LICENSE.txt`. The Python package is not bundled or run on a server.

Browser conversion bundles [Mediabunny 1.62.1](https://github.com/Vanilagy/mediabunny), licensed under MPL-2.0. Its license is included at `dist/mediabunny-LICENSE.txt`; exact dependency and rebuild instructions are in `package-lock.json` and this README.
