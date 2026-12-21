# Spectator View SDK · Plugin 0.6.3

Install with Node and your web bundler.

    npm install https://spectatorview.com/downloads/spectator-plugin-0.6.3.tgz

Version 0.6.3 targets 30 fps for MRBD capture. The app can render faster on the glasses. Studio can request 15 fps while setting up a low power preview. The plugin returns to 30 fps for recording. Pass `maxFps` to request another sampling rate. Updates are limited by app rendering, device transfers and relay acknowledgements. The built-in MRBD demo and third-party apps use the same pixel transport. To upgrade, install 0.6.3, rebuild and reopen the glasses app. Deploy the relay and Studio first for self-hosted upgrades. The new sender falls back to Base64 JPEG with older relays and viewers.

Both entry points share a clock-synchronized transport. Only the MRBD entry loads the DOM rasterizer. Import the relevant adapter in the recording route. Hosted defaults are https://spectatorview.com/ and https://er-record-api.coob1113.workers.dev. For a self-hosted installation pass your own HTTPS apiUrl and studioUrl.

## Meta Ray-Ban Display

    import { startMRBD } from 'spectator-plugin/mrbd';
    const root = document.getElementById('root')!;
    const plugin = await startMRBD(root, () => mountYourApp(root));
    // Optional. Pass {apiUrl, studioUrl} as the third argument.

The helper starts immediately on ordinary URLs. On ?record=1 it shows a four-digit PIN and a focused Skip button, then calls the original mount once. It attaches a DOM adapter after the preview handshake and closes on pagehide. Ensure the capture root includes overlays and portals. The adapter tracks focus, scrolling, DOM mutations and settled animation frames. It captures up to 1024 pixels per side. HTML rasterization, especially custom fonts and complex CSS, can limit frame rate. Test CSP, fonts, CORS-protected assets and canvas/WebGL separately. For a canvas renderer, attach canvasAdapter as shown below. Custom adapters returning JPEG data URLs or binary JPEGs remain compatible. Use performance.timeOrigin + performance.now() in milliseconds at sample time.

## Even G2

Capture setTimeout and clearTimeout in a separate module imported before the Even SDK. The SDK can replace global timers.

    import { G2Recorder, pair } from 'spectator-plugin/g2';
    import { CreateStartUpPageContainer, TextContainerProperty } from '@evenrealities/even_hub_sdk';

    async function launch(bridge, nativeTimers) {
      if (new URLSearchParams(location.search).get('record') !== '1')
        return startYourApp(bridge);
      const plugin = new G2Recorder({timers: nativeTimers});
      let attempted = false, pageCreated = false;
      const connected = await pair(plugin, async (pin, skip) => {
        const page = new CreateStartUpPageContainer({
          containerTotalNum: 1,
          textObject: [new TextContainerProperty({
            containerID: 1, containerName: 'pair', xPosition: 12, yPosition: 40,
            width: 552, height: 190, isEventCapture: 1,
            content: ['Spectator View', pin, 'spectatorview.com', 'Tap to skip'].join('\n')
          })]
        });
        attempted = true;
        if (await bridge.createStartUpPageContainer(page) !== 0) throw Error('PIN page rejected');
        pageCreated = true;
        plugin.useExistingPage();
        return bridge.onEvenHubEvent(({sysEvent, textEvent}) => {
          const type = sysEvent?.eventType ?? textEvent?.eventType;
          if (type === 0 || (type == null &&
              ([1, 2, 3].includes(sysEvent?.eventSource) || textEvent?.containerID === 1))) skip();
        });
      }, nativeTimers);
      if (attempted && !pageCreated) throw Error('Reopen the app to retry the G2 display.');
      if (connected) window.addEventListener('pagehide', () => plugin.close(), {once:true});
      return startYourApp(pageCreated ? plugin.wrapBridge(bridge) : bridge);
    }

Pass the wrapped bridge to all rendering code. Call plugin.close() on real app exit. A skipped gate still needs the wrapper when its native PIN page was created, to avoid a second native startup. Add the network permission with whitelist ["https://er-record-api.coob1113.workers.dev"] and repack installed builds. Use your own API origin for self-hosting.

The G2 plugin copies accepted app display commands. Native text and scroll behavior are approximations. It does not expose a physical framebuffer. The MRBD plugin samples an app-owned DOM root. Neither captures system menus or unrelated apps.

## Audio and timing

Use plugin?.cue('select'), 'success' or 'error' for short UI sounds. For app-owned Web Audio only, plugin?.attachAudio(bus) taps a dedicated output node and returns a cleanup function. Never attach a microphone, call audio or a mixed private bus. This optional PCM tap requires browser ScriptProcessor support. The recorder must opt in to app sounds. System audio is unavailable. The recording device captures narration locally.

Source timers, WebSocket messages, image decode and rendering vary across devices. Studio samples the round trip, aligns clocks and uses a bounded delay for camera and microphone. Timing refers to app output, not actual light on the lenses.


## Integration checks

Studio sends ready when pairing completes. The app should start once and keep sending full-quality updates through preview, recording and subsequent takes. Studio enables app sounds separately during opted-in takes.

| Content | Recommended capture |
| --- | --- |
| G2 text, lists, images | Wrap every accepted bridge operation. Compare native line wrapping, selection and grayscale against hardware. |
| MRBD HTML and CSS | Use startMRBD and keep overlays inside the root. Test loaded fonts, scrolling, focus, external assets and animations. |
| Canvas and WebGL | Use canvasAdapter with a readable canvas. For WebGL use a retained copy when the drawing buffer is discarded. |
| Video | Draw app-owned, readable frames to a canvas. Verify cross-origin permissions. Protected playback is unsupported. |
| App audio | Attach an app-only output bus. Check opt-in and a silent second take. |

For apps drawn on a single canvas, attach the public canvas adapter after pairing. It reads the canvas at its native resolution, up to 1024 × 1024. Include all visible UI in that canvas. Keep the DOM adapter if HTML overlays are part of the display.

    import { startMRBD, canvasAdapter } from "spectator-plugin/mrbd";

    const plugin = await startMRBD(root, () => mountYourApp(root));
    plugin?.attach(canvasAdapter(canvas));

For a continuously animated app, pass `{ continuous: true }` as the second argument to canvasAdapter. Studio will request a fresh frame after a gap. Optionally pass `capturedAt: () => lastPaintTime` to skip unchanged samples. Update lastPaintTime with `performance.timeOrigin + performance.now()` immediately after drawing. See src/demo.ts for the working demo.

If one rectangular canvas sits on black next to a static HTML scoreboard, pass `{ canvasLayer: "canvas.table-canvas" }` to startMRBD. Studio refreshes the HTML on changes and copies just the canvas during motion. Use this only for an unobstructed, untransformed canvas without overlays, borders or other moving surfaces. The default still captures the full layout.

To skip idle frames, supply `paintedAt(canvas)` alongside `canvasLayer`. Return the time of its most recent paint in epoch milliseconds (`performance.timeOrigin + performance.now()`), or undefined for a surface that always needs sampling. Focus, layout mutations, animation and resync still trigger captures. A centered canvas with `object-fit: contain` is supported. For expensive toolkit screens, `styleProperties` optionally restricts the CSS properties copied into each HTML snapshot. Check every screen if you use it.

### Display transport

Studio advertises the codecs its browser can decode. The MRBD adapters try real-time H.264, then VP8. If these are unavailable, WebP sends changed areas over the previous frame at the original resolution. Independent JPEGs work with older installations. To compare with the old transport, pass `{ jpegOnly: true }` to canvasAdapter. Existing integrations calling captureCanvas directly still produce JPEGs.

During High capture the built-in adapters preserve the recording quality target even if the preview stalls. Outside High the sender adapts the video bitrate and keeps 2–14 updates in flight. Studio decodes dependent updates in sequence, requests a key frame after a gap, and can disable a failing decoder for the session. Open https://spectatorview.com/ and check More settings → Connection details to see the negotiated format. Your export settings remain independent of this link.


### Recovery during high-quality takes

With an updated relay and Studio, the MRBD plugin continues sampling when live uploads stall. During a high-quality take the plugin writes unsent compressed display frames to IndexedDB on the app origin. It clears them after transfer or cancellation. If local storage is unavailable or full, live capture continues without additional recovery. The plugin uses your existing capture adapter and never requests camera or microphone access.

Keep the glasses app open after Stop while Takes shows **Receiving display frames**. Version 0.6.1 or later buffers up to 200 MB (200,000,000 bytes) or 36,000 missed display frames per take, whichever comes first. After Stop, Studio waits up to 20 minutes for the remaining frames. These limits apply only to recovery. Live recording continues and High uses the frames received. The relay still enforces traffic safeguards and a one-hour session lifetime. Starting another take, closing the app or disconnecting can end recovery early. The small version is available immediately. Older relays, older plugins and display-only recording keep live capture. Studio can only recover pixels the app actually captured.
