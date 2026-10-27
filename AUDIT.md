# Repository review: BastienGimbert/tiktok-quality

Reviewed source commit: `5fc3907734a464c9c064233bfc3d341d8f4dbfdb` (2026-06-16). This is a source review and local test, not a guarantee of future code, package releases, or platform behavior.

## Provenance and license

- The repository identifies Bastien GIMBERT as author and includes an MIT LICENSE file.
- The checked-out shallow history contains the v1.0.0 commit. A short public history gives little evidence of long-term maintenance or independent review.
- The README says it reverse engineered output from an Editing News browser extension and reports 1080p60 success through a checker bot. That claim is not independently established by the repository tests.

## Dependencies and behavior

- `pyproject.toml` lists no runtime Python dependencies. Optional test dependency is pytest; build uses hatchling.
- The transform reads the entire input MP4, parses boxes, and writes a new file. It makes no network requests and does not ask for TikTok credentials.
- The CLI invokes local `ffprobe` via `subprocess.run` only for optional verification, using an argument array and a 30-second timeout. The `--check-deps` option prints suggestions; it does not install anything.
- The GitHub Actions workflow runs tests and builds, then publishes to PyPI on version tags. It uses third-party GitHub actions and PyPI publishing credentials. No suspicious network or shell execution appeared in the runtime transformation path reviewed.

## Technique and evidence

- The transform rewrites MP4 sample tables to declare nine ghost samples for each real sample by default. The ghost entries point to a shared eight-byte filler NAL. It does not create any real 60 fps frames or improve the encoded pixels.
- The included tests cover basic box builders and parsers. They do not test a full transform, corrupted input, TikTok upload, or actual playback quality.
- On a locally generated two-second 60 fps H.264/AAC fixture, upstream produced an MP4 that `ffprobe` could parse, but FFmpeg decoding with `-xerror` failed after reporting missing pictures in the eight-byte ghost samples. The browser port now matches upstream byte for byte on this fixture and a 1920x1080 landscape clip; strict decoding still fails. It is offered as an experimental option at the owner's request.
- The upstream parser has weak bounds checks, loads whole files into memory, and can exit the process on malformed input. These are reasons not to run it directly on public uploads.

## Site controls

- No server accepts video files. JavaScript reads selected files only in the visitor's browser; a separate worker performs the computation.
- Format, size, sample count, box count, and chunk-offset guards reject unsupported or malformed inputs. The page's content security policy blocks outbound connections. It reads at most 64 MB of `moov` metadata into memory and retains the media payload as a file slice.
- The standard fast-start option moves `moov` metadata before `mdat` when needed and patches real chunk offsets. A generated non-fast-start test clip became a valid fast-start MP4 with unchanged 60 fps, frame count, dimensions, and file size; strict FFmpeg decoding succeeded. A separate browser-local option applies the upstream ghost-sample transform to supported H.264 MP4 clips up to 250 MB.
- For clips above 60 fps and at most 250 MB, the optional browser conversion uses Mediabunny and WebCodecs to encode real frames at 60 fps. It runs in a worker and verifies the result before offering a download. A two-second 120 fps fixture converted to a 60 fps, 120-frame H.264 MP4 that passed strict FFmpeg decoding. Larger clips use the shown FFmpeg command on the visitor's computer.

## Conclusion

I found no obvious malicious runtime behavior at the reviewed commit, but cannot certify absolute safety. The ghost-sample output is experimental because strict decoding fails. The standard option produces valid MP4s in the tested cases. Neither option can control TikTok's transcoding or promise 60 fps playback.
