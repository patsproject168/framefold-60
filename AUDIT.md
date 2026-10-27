# Framefold 60 method review

## Source and provenance

The duration patch was derived from two files supplied by the site owner: `1027(1).mp4` and `1027(1)_compressbase.mp4`. Their media data and video/audio track boxes were byte-identical. The treated file was 59 bytes larger: a version 1 `mvhd` box with a maximum 64-bit duration added 12 bytes, and a comment tag added 47 bytes. Our browser output matched the treated file byte for byte for this pair.

This is evidence of what changed in that sample. It does not prove that the same patch works for every MP4, that CompressBase uses no additional methods for other inputs, or that TikTok preserves published bitrate.

## Behavior and limits

- The site has no video upload endpoint. Video processing runs in the visitor's browser, and its content security policy blocks outbound connections.
- The duration patch reads MP4 metadata and leaves video/audio samples untouched. It accepts one standard, unfragmented `moov` and `mdat`, a version 0 movie header, files up to 2 GB, and metadata up to 64 MB.
- A file with `moov` before `mdat` is handled without changing media offsets: the original `moov` becomes a same-size `free` box and the patched `moov` is appended. This output passed a full FFmpeg decode check on the local fixture.
- The owner's treated file also passed a full FFmpeg decode check at 1920×1080, 60 fps, with 4,404 real H.264 frames and AAC audio.
- Browser conversion is limited to 250 MB source files and supported WebCodecs inputs. It verifies H.264, 59–60.1 fps, and unchanged dimensions before applying the duration patch. It re-encodes, so its media bytes differ from the source.
- Standard fast-start preparation does not apply the duration patch and preserves encoded samples in tested cases.

## Practical result

The maximum movie duration value is unusual. Other players or upload services may reject it or interpret duration differently. TikTok's behavior is outside the site's control. Verify a posted result by downloading its playback file and comparing real frame rate, resolution, and bitrate with the source.
