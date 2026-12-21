# Third-party assets

- The G2 demo and source packager use fflate 0.8.4. Its MIT license is in `public/licenses/fflate.txt`.
- [Mediabunny 1.66.8](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz) provides local demuxing, encoding and muxing for high-quality exports. The export worker bundles it without local modifications. Its MPL-2.0 license and source link are in `public/licenses/mediabunny.txt`.

- `@mediapipe/tasks-vision` 1.3.0: Google MediaPipe, Apache-2.0. Runtime LICENSE/NOTICE are distributed under `public/licenses/`. The `vision_wasm_module_internal` JS/WASM pair is copied by `scripts/prepare-assets.mjs` and used by the module worker. The in-page fallback uses the same module runtime.
- Face Landmarker model: official MediaPipe distribution, https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task. Model/documentation: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker. The shipped file is the unmodified download, served locally for reproducibility.
- `@evenrealities/even_hub_sdk` 0.0.16 powers the G2 demo. Its MIT license is included in `public/licenses/LICENSE-even-hub-sdk`.
- `@evenrealities/pretext` 0.1.4: official G2 font measurement package. Used for text widths/wrapping; does not provide a physical display capture or guarantee identical glyph rasterization.
- The quartz assets under `public/debug` are unchanged assets from G2 Debug Lab. The hosted debug build is excluded from the source release.
- Face-tracking validation used Google's example `https://storage.googleapis.com/mediapipe-assets/portrait.jpg`, converted to a fake-camera Y4M stream under ignored `artifacts/`. This test image and its recordings are not part of the deployed app or committed repo.

`@evenrealities/pretext` declares the MIT license in its published package metadata (https://www.npmjs.com/package/@evenrealities/pretext).

Spectator View Plugin includes modern-screenshot 4.7.0 in the MRBD bundle under its MIT license. See `sdk/LICENSE-modern-screenshot` and `public/licenses/modern-screenshot.txt`. The downloadable source release excludes the private G2 debug example, quartz files and any local camera test fixtures.

The [ski demo still](ski-demo.jpg) supplies a frame for face-tracking tests. The trailer, cover and glasses examples use original Spectator View recordings. Studio screenshots show the interface with previously recorded demos played through a virtual camera. The trailer includes an original instrumental soundtrack. The recordings and artwork, including the files in [images](images/), are excluded from the MIT license for the code.

The hosted homepage uses contributed recordings. The carousel videos and hosted sharing image are excluded from the source distribution. To use your own footage, provide matching `media/<id>-demo.mp4` and `media/<id>-demo.jpg` files for entries in `src/showcase.ts`. If no pairs are present, the homepage omits the carousel.
