# Framefold 60

A free static website that inspects local MP4 clips, converts clips above 60 fps to a real 60 fps H.264 MP4 in supported browsers, and moves MP4 metadata before media data for clips that are already 60 fps. There is no upload endpoint, account, TikTok integration, analytics, or paid service. The earlier ghost-frame generator was removed because strict decoding failed.

The site offers a manual upload path to TikTok Studio. A second, official TikTok Direct Post path is shown as unavailable until the owner registers a TikTok developer app and receives approval for Content Posting API scopes. The site does not request TikTok passwords or imply that direct posting is currently active. TikTok states that unaudited Direct Post clients are restricted to private posts.

## Limits

- Standard, unfragmented MP4 with one H.264 or H.265 video track and one `mdat` box
- 32-bit (`stco`) or 64-bit (`co64`) chunk offsets; version 0 or 1 media timing
- Inspection and lossless fast-start preparation: 2 GB, 200,000 video samples, and 64 MB of MP4 metadata in memory. Media bytes remain a file slice.
- Browser conversion: 250 MB source limit, browser WebCodecs support, and enough local memory to hold the converted MP4. It uses Mediabunny 1.62.1 to select real source frames and encode H.264/AAC at 60 fps. Video bitrate targets are 10, 20 (default), or 30 Mbps; actual bitrate varies with the video and encoder. A free FFmpeg command matching the selected target is shown when browser conversion is unavailable or unsuitable.

The browser tool cannot create missing real frames from a clip below 60 fps or force TikTok playback quality. TikTok's [Media Transfer Guide](https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide) documents MP4 and H.264 as recommended, with an upload maximum of 60 fps. TikTok may still transcode valid uploads. See [AUDIT.md](AUDIT.md).

## Local use

Run `npm ci` and `npm run build`, then serve `dist/` over HTTP, for example `python -m http.server 8000 -d dist`, and open `http://localhost:8000`. Browser workers require an HTTP origin.

## Tests

`npm test` requires FFmpeg on `PATH` and generates disposable synthetic H.264/AAC fixtures in the operating system's temporary directory. No video files are stored in the repository. The prepared non-fast-start fixture was also decoded with `ffmpeg -xerror` and probed to confirm the same 60 fps, frame count, and dimensions.

The browser conversion was tested with a generated 120 fps H.264/AAC clip. Its downloaded output probed as 60 fps with 120 frames in two seconds and passed strict FFmpeg decoding.

```text
ffmpeg -f lavfi -i testsrc2=size=360x640:rate=60 -f lavfi -i sine=frequency=440:sample_rate=48000 -t 2 -c:v libx264 -pix_fmt yuv420p -c:a aac fixture-tail.mp4
```

## Attribution

The repository [BastienGimbert/tiktok-quality](https://github.com/BastienGimbert/tiktok-quality), copyright (c) 2026 Bastien GIMBERT, MIT license, motivated the audit. Its ghost-sample method is not used in this version. The browser code is an independent fast-start relocation implementation and does not bundle the Python package.

Browser conversion bundles [Mediabunny 1.62.1](https://github.com/Vanilagy/mediabunny), licensed under MPL-2.0. Its license is included at `dist/mediabunny-LICENSE.txt`; exact dependency and rebuild instructions are in `package-lock.json` and this README.
