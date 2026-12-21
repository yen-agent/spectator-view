# Recording with Spectator View

[Open Studio](https://spectatorview.com/) · [Watch the 24-second trailer](https://spectatorview.com/trailer.mp4) · [Demo apps](https://spectatorview.com/integration#try-view)

![Spectator View Studio showing a connected Meta Ray-Ban Display pool game with camera, narration and display controls](images/studio.jpg)

## Record

1. Open a recording-enabled app on the glasses. For [Spectator View](https://spectatorview.com/integration.html#try-view), scan the Even G2 QR or add the MRBD link to Meta AI’s Web Apps.
2. On another device open Studio and select Connect glasses. Enable camera access for Face overlay or select Display only. Enter the PIN, then Enter Studio. One recorder per session.
3. Pairing opens a live preview. Drag and pinch on the display or use the precision controls. Configure audio, countdown and layer recording before each take. Press Record when ready. Adjust brings back the controls during a take.
4. Stop returns to preview with the app still connected. Record again immediately or open **Takes** to preview, share or delete recordings. Each take shows the local recording date and time. On desktop, use **Download** for the version you want. On mobile, tap **Small** or **High quality** to share it. Browsers without file sharing save the selected file locally. Browser storage can be cleared or evicted. Disconnect ends the session.
5. Separate layers are optional in Face overlay mode. Find these files under **Takes → Layers**. The normal video retains selected audio. The two additional silent files contain the delayed camera and the same projected overlay on black, including tracking, framing, mirroring and glow. Use Screen or Add to combine externally. These files use the live preview resolution. Extra encoders require more resources and their timestamps may differ slightly.

Wearer POV anchors a perspective-correct 3D panel in front of the eyes. Audience keeps the same perspective and fits the corners into the recording. Mirror UI starts on for Wearer POV and off for Audience and Display only. Toggle it independently of Mirror camera. Both controls affect the recording. Landscape is the default. Portrait is optional. Camera pose, mixed audio and video export stay local. Keep Studio visible. Switching away from Studio or losing the glasses connection stops recording. A pairing lasts one hour from connection, including time spent in preview. The browser selects MP4 or WebM. Hardware codec support varies.

### Recording a game that uses its own microphone

Turn on **Mic** in Studio for narration. Studio prefers a built-in microphone on the device running Studio and skips inputs identified as glasses. You can choose a different microphone under **Sound → Studio mic**. Browsers sometimes hide input names until permission is granted.

Close the Sound panel before starting the game. Studio opens its microphone for the visible level meter or a take, then releases it. For Whistle Hero, start **Use mic** on the glasses, tune with a whistle and press **Record** in Studio. The game processes the whistle locally. Only the Studio microphone provides narration.

### Even G2 demo

The [G2 demo](https://spectatorview.com/demo.html?platform=g2&record=1&v=2) shows the PIN in the Even app and on the glasses. Once paired, the phone shows connection status. The animation stays on the glasses and in Studio. The standalone browser demo still shows a preview.

The native demo uses a text heading, a single 288 × 144 animated image and a gesture hint. It sends compressed grayscale PNG bytes, waits for each transfer and targets up to four frames per second. It can switch to two smaller tiles or a moving text marker if the host rejects images.

If the Even app closes during an image transfer, select **Use text animation only** below the PIN before connecting Studio. This mode handles gestures without sending images. Select **Try images** on the phone to switch back without pairing again.

### Export quality

On supported browsers, Face overlay takes produce two versions by default. **Takes → Small** shares the 720p video seen in preview, including its audio mix and any dropped frames. **High quality** appears beside **Small** once Studio finishes the second render at the selected resolution. Processing starts locally after Stop and pauses during a new take. Open Takes to check progress, retry a failed render or cancel it. A reload restarts unfinished processing. Cancel keeps the small version. Delete removes the whole take.

For the second pass, Studio temporarily stores an encoded copy of the camera stream at its native resolution, mixed audio, timestamped display snapshots, head poses and changes to framing, effects and sync. The renderer uses the camera timeline, interpolates nearby poses, and aligns received display frames by capture time in Auto or by the chosen manual delay. Studio archives incoming MRBD packets before preview decoding, so High can use updates the preview skipped. The MRBD plugin can also deliver buffered frames after Stop. Frames never captured by the source are unavailable. Original footage and intermediate data stay in this browser and are removed when the export succeeds or is canceled. Failed exports retain the inputs for Retry. Choose the camera before recording. Switching camera devices during this mode is disabled.

Turn off **Also render a high-quality video** under **More settings** for a single live export at the selected resolution. This is also the default for Display only and browsers without the required local video processing support. The small video remains available if a second encoder or local storage fails.

Choose resolution and compression before each take. Auto selects 1080p when the cropped camera frame is large enough, otherwise 720p. Display only defaults to 1080p. Explicit 4K requests a higher resolution from the active camera. The panel flags upscaling if the actual frame is smaller. A larger video cannot restore missing camera or glasses pixels.

| Resolution | Balanced target | High target |
| --- | ---: | ---: |
| 720p | 5 Mbps | 9 Mbps |
| 1080p | 12 Mbps | 20 Mbps |
| 4K UHD | 32 Mbps | 48 Mbps |

Studio targets 30 fps for the camera and High export. Low power preview defaults on for touch devices in Face overlay mode. It targets 15 fps for the preview and Small copy and leaves the original camera track and recorded UI at full cadence. With High disabled, recording returns to 30 fps. Separate layers or a failed High capture restore normal preview speed. Change it in More settings. High can still preserve faster UI footage from apps that request it. Studio prefers H.264 High Profile in MP4. Codec availability, delivered frame rate and actual bitrate depend on the browser and device. Selected audio targets 192 kbps in Balanced and 256 kbps in High. The MB/min estimate covers live files and selected audio. Temporary recording data and the finished render need additional space. The second pass scales the High target with frame rate above 30 fps. A faster display may produce a larger file. At 1080p Balanced a silent take uses roughly 90 MB per minute, or 270 MB per minute with separate layers. Try 1080p if 4K or recording multiple layers slows down tracking.

Studio writes video fragments to this browser’s IndexedDB as the encoder produces them. There is no fixed time or file size cutoff for storage-backed takes. The available space and write speed on your device matter. Studio warns when space runs low and stops if writes fall behind or space runs out. After an interruption, Takes can recover committed fragments, though the last seconds may be missing. If browser storage is unavailable, temporary recordings stop at about 128 MiB and must be saved or shared before closing the tab.

In Precise positioning, Stabilization controls how much head tracking noise is filtered. The default is 65%. Turn it down for faster small movements or up for steadier framing. Glow adds a blurred copy of the projected overlay and is included in the exported overlay layer.

If face tracking cannot start in a background worker, Studio tries a browser fallback at up to 15 tracking updates per second. It loads the extra runtime only on demand. A model download failure or timeout leaves the camera running with a fixed overlay. Use Retry face tracking during setup or in Display → Precise positioning. In [Studio](https://spectatorview.com/), open **••• → Connection details** to see the tracking mode. During a take, press Adjust first.

## Timing

Five initial round trips estimate relative clock offset using four timestamps. The fastest recent sample is used, with periodic refresh. MRBD timestamps the start of DOM rasterization and G2 timestamps accepted display updates. The MRBD plugin samples the app at 30 fps by default, independently of the game’s refresh rate. It adapts the number of unacknowledged frames from 2 to 14 based on measured round trips and congestion. MRBD sends compressed display pixels. Studio processes dependent updates in order and requests a key frame if the sequence breaks or decoding falls behind. In Connection details, UI counts display updates accepted for presentation, Studio counts preview draws, and Tracking counts successful pose estimates over the past second. Camera counts incoming camera samples and Shown counts distinct camera samples used in the composite. These counters describe the preview. The encoder can drop additional frames. A static app can show zero UI updates while the panel continues to follow your head. The browser timestamps camera samples and pose estimates against the same local clock and draws the latest UI on each preview frame. Studio displays the latest decoded UI immediately, with app sounds on arrival. It buffers only the camera and microphone, and interpolates head pose at the selected video timestamp. The renderer projects a textured plane using WebGL with a software fallback. Focal length and depth are estimates.

The MRBD demo uses the same canvasAdapter as any canvas app. Studio receives pixels at the original 600 × 600 resolution. The DOM adapter captures HTML and CSS through the same encoder. On compatible devices, Studio negotiates H.264 or VP8 with the plugin. WebP can transmit just the changed regions. JPEG is the final fallback and remains available to older apps. Check [Studio](https://spectatorview.com/) under More settings → Connection details for the active codec. Use the [JPEG comparison](https://spectatorview.com/demo.html?platform=mrbd&record=1&transport=jpeg) for a baseline.

Automatic delay starts with an estimate from the initial clock probes. After five timestamped frames it follows median capture-to-render time over up to nine recent frames. Studio uses camera capture timestamps when the browser provides them. For optional adjustment, open Fine-tune sync and drag Camera and voice delay during preview or recording. Drag right to delay camera and narration if the UI trails a gesture. Drag left to delay UI and app sounds if the UI arrives first. Zero disables both delays. Changes take effect gradually and may briefly change the pitch of narration. Select Restore automatic sync to resume matching. Delay cannot restore dropped states. Network asymmetry, camera pipeline delay, native rendering, optics, and smoothing limit precision. The live timing readout measures app-to-browser delivery, not lens latency. Legacy plugins lack clock probes and use arrival timing. The original MRBD relay remains available at https://spectatorview.com/?legacy=mrbd for old PINs.

### Recovering display frames

With MRBD plugin 0.6.0 or later, Studio asks for a temporary buffer only when recording a high-quality take. The source saves unsent display packets in its own browser storage. Studio writes them to the take as they arrive. Keep the glasses app open while Takes shows **Receiving display frames**. Version 0.6.1 or later buffers up to 200 MB (200,000,000 bytes) or 36,000 missed display frames per take, whichever comes first. After Stop, Studio waits up to 20 minutes for the remaining frames. These limits apply only to recovery. Live recording continues and High uses the frames received. Recovery needs local storage on both devices, an active connection and time remaining in the paired session. The preview may slow during this interval. Recording uses a higher display bitrate independent of live network pressure. Starting another take ends the previous transfer and keeps the frames already received. The relay forwards delayed frames only to the requesting viewer. Local replay inputs are removed with the other temporary source data.

In **Connection details**, Captured shows samples encoded by the plugin, Received counts live packets arriving at Studio, and UI counts display updates accepted by the preview. The recovered count only includes late packets added after Stop. Static interfaces and deliberate holds can legitimately show low numbers. An app still using an older plugin must be rebuilt to enable sender buffering. G2 keeps its existing structured updates.

### Video compression benchmark

Run `node scripts/benchmark-codecs.mjs` with the dev server running. Set `PW_CHANNEL=chromium` to use full Chromium. The benchmark uses 120 samples from the 600×600 MRBD demo, including two gestures. It compares JPEG at quality 0.88 to real-time H.264 and VP8 at a 2 Mbps target with a keyframe every second. It decodes the video streams locally. Bitrates are normalized to 30 fps and exclude network overhead.

One desktop Chromium run measured 13.05 Mbps for Base64 JPEG, 9.78 Mbps for binary JPEG, 1.64 Mbps for H.264 and 1.96 Mbps for VP8. Both video decoders returned all 120 frames. This is a bandwidth comparison, not a visual quality or glasses hardware test. Actual throughput depends on the glasses, browser, upload connection and cost of rendering each app. The glasses link does not change the local video export codec or bitrate.
