# Release checklist

Start from a fresh checkout or the extracted [source archive](https://spectatorview.com/downloads/spectator-source.zip) with Node 22.12+ and npm. Keep all test recordings outside the release.

## Automated checks

```sh
npm ci
npm audit
npm run check
npx playwright install chromium
npm run test:browser
```

- Install FFmpeg and ffprobe on the test machine. Playwright starts Vite on port 5190 and the development relay on port 8790 if needed. Leave `BASE_URL` and `TEST_API` unset for local tests. Do not run the load or recovery scenarios against production.
- `npm run check` builds the site and plugin, type-checks and dry-runs all three Workers, runs unit and integration tests and checks the release files. The plugin test installs the tarball offline and exercises Node ESM, NodeNext and bundler resolution outside the checkout.
- Browser tests use simulated devices and a controlled G2 host. They cover PIN gating and Skip, input handling, separate layers, tracking recovery, sound permissions, take storage, export, sharing, the guide and the feedback form. Form submission is intercepted. Media and the optional debug app are omitted from the source release, so their tests may skip.
- For timing and longer recovery tests, run `TIMING_TEST=1 LONG_RECOVERY=1 npm run test:browser`. Set `FACE_TEST_VIDEO` to an absolute path to a consented Y4M video for the positive face recording test. Set `LEGACY_APP` only when testing an older MRBD integration that you control. The legacy test uses the separate compatibility relay.
- Repeat the face and recovery cases with `POWER_PREVIEW=1` for the touch-device preview path. Check the report for skips. Browser timing measures encoded video, not light on the lenses.

## Before announcing

1. Open the hosted landing page, both developer prompts and both demo links on desktop and phone. Confirm the share preview, QR destinations, plugin version and source download. Build the downloaded source separately.
2. On physical G2 glasses, scan the QR in Even Hub, pair with desktop Studio, watch the display for at least a minute, swipe, tap and exit. Reopen, skip pairing and check that the app starts once. Compare the glasses and recording for missing updates.
3. On Meta Ray-Ban Display, launch through Meta AI, pair and check navigation, pinch and Back. Test narration on the recording device. For a microphone-controlled game, make sure it responds to sound with Studio connected.
4. On mobile Safari and desktop Chrome, record two takes in succession. Verify camera permissions, face loss and reacquisition, a momentary connection interruption, Small playback, completed High playback, audio sync and separate layers. Save and play the files outside Studio. Check deletion after reloading the page.
5. Check feedback destinations and service health. Test actual inbox delivery only with a permitted recipient. Check Git history and media rights separately before changing repository visibility. The downloadable archive excludes hosted footage and the Git history.
