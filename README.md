# Spectator View

Record a smart glasses app with the wearer and the display in the same shot. Spectator View places the app’s display in front of the wearer and tracks it as they move. You can also record the display on its own.

[Open Studio](https://spectatorview.com/) · [Try the demos](https://spectatorview.com/integration#try-view) · [Add to your app](https://spectatorview.com/integration) · [SDK guide](sdk/README.md)

<img src="docs/ski-demo.jpg" alt="A Spectator View recording of a skier wearing smart glasses, with a trail map projected beside his face" width="460">

## Try it without glasses

1. Open the [Even G2 demo](https://spectatorview.com/demo?platform=g2&record=1&v=2) or [Meta Ray-Ban Display demo](https://spectatorview.com/demo?platform=mrbd&record=1) in a separate window.
2. In [Studio](https://spectatorview.com/), select **Connect glasses**. Allow camera access or choose **Record the display only**. Enter the four-digit PIN from the demo.
3. Check the preview and press **Record**. Use the arrow keys in the demo window to trigger an input. For a face recording, keep Studio visible and use a second window or device for the demo.
4. Stop recording and open **Takes** to save your video. You can record another take without pairing again.

For physical glasses, [scan the QR code for your device](https://spectatorview.com/integration#try-view).

## Add recording to an app

Use the [integration prompt](https://spectatorview.com/integration) with your coding agent, or install the plugin in an app you control.

```sh
npm install https://spectatorview.com/downloads/spectator-plugin-0.6.3.tgz
```

| Glasses | Entry point | What Studio shows |
| --- | --- | --- |
| Even G2 | [`spectator-plugin/g2`](sdk/README.md#even-g2) | Text, lists and images reconstructed from accepted Even Hub display commands |
| Meta Ray-Ban Display | [`spectator-plugin/mrbd`](sdk/README.md#meta-ray-ban-display) | The app’s rendered HTML or canvas, including supported overlays |

The plugin captures your app’s output. System menus and other apps are outside its scope. Native text and display timing may differ from what appears on the lenses.

**Recording options** include face tracking, precise placement, mirroring, glow, narration, optional app audio, separate camera and projected overlay layers, and a higher-quality render on supported browsers. See the [recording guide](docs/RECORDING.md) for export settings, synchronization and recovery.

## Privacy

Camera footage, head tracking, narration and recorded takes stay in the Studio browser. The relay carries the app display and any app audio you enable. On-screen private information can appear in the recording. Use sample data and save takes before clearing browser storage.

A PIN is valid for three minutes and pairs one recorder. Sessions expire after an hour. The relay limits creation and pairing attempts. Only share the PIN with the intended recorder.

## Run locally

Use Node.js 22.12 or newer and npm. No Cloudflare account is required for local development.

```sh
git clone https://github.com/coob113/spectator-view.git
cd spectator-view
npm ci
npm run backend:dev
```

In a second terminal in the same directory, run `npm run dev`. Open [local Studio](http://localhost:5190/) and a [local demo](http://localhost:5190/demo.html?platform=mrbd&record=1) in separate windows. The local relay listens on port 8790.

`npm run check` builds the site and plugin, validates the Workers without deploying them, runs tests and checks the packaged SDK in a fresh project. For browser tests, install FFmpeg and ffprobe, run `npx playwright install chromium`, then `npm run test:browser`. See [verification](docs/VERIFICATION.md) for optional fixtures and physical device checks.

## Project layout

| Directory | Contents |
| --- | --- |
| [src](src) | Studio, face tracking, rendering, recording and demo apps |
| [sdk](sdk) | The plugin, glasses adapters and transport |
| [worker](worker) | Cloudflare relay and single-use PIN pairing |
| [mail](mail) and [metrics](metrics) | Optional feedback and opt-in usage counts |
| [tests](tests) | Unit, integration and browser tests |

This repository contains selected, tested changes from the hosted service. Updates are published manually, so [spectatorview.com](https://spectatorview.com/) may run a newer build. The hosted gallery and G2 Debug Lab are separate from this distribution.

## Self-host

Clone this repository or [download the source ZIP](https://github.com/coob113/spectator-view/archive/refs/heads/main.zip). The Studio frontend and the pairing relay deploy separately.

1. Run `npm ci`. Choose a unique Worker name in `worker/wrangler.jsonc`. Keep the Durable Object bindings and SQLite migration. Run `npx wrangler login`, `npm run backend:types`, `npm run backend:check`, then `npm run backend:deploy`.
2. Set `VITE_API_URL` to your HTTPS Worker origin before running `npm run build`. Alternatively, proxy `/api` and WebSockets through your Studio origin. Publish `dist` over HTTPS with extensionless HTML routes. On Cloudflare Pages use the repository root, Node 22, `npm run build` and `dist`.
3. Install `dist/downloads/spectator-plugin-0.6.3.tgz` in the glasses app. Pass your Worker URL to `apiUrl` and your website to `studioUrl`. The developer guide uses the site and relay you configured. Update the G2 pairing text and allowed network origin.
4. Both included QR codes launch the hosted demos. Replace `public/launch-view.png` using Even Hub CLI with your own `/demo.html?platform=g2&record=1` URL and `public/launch-meta.png` with a QR for your own `/meta` URL. Rebuild before distributing them.

## Optional services

### Feedback

Set the site origin, alias and allowed sender in `mail/wrangler.jsonc`. Verify your destination addresses in Cloudflare. Store `PRIMARY_INBOX` and optionally `SECONDARY_INBOX` as Worker secrets. Set `SECONDARY_VERIFIED` to `"true"` only when both addresses are verified. The form and direct mail share the same recipient list.

Deploy the mail Worker and point `VITE_FEEDBACK_URL` to its URL ending in `/feedback`. Without that URL the production build links to the creators on X. For direct email, set the alias’s Cloudflare Email Routing action to **Send to a Worker** and select the deployed mail Worker. A rule forwarding directly to one address bypasses the shared recipient list.

### Usage counts

Anonymous counts are off by default. To enable them for your own installation, change the allowed site in `metrics/wrangler.jsonc` and the hostname check in `src/main.ts`. Deploy the metrics Worker separately and store `REPORT_KEY` as a Worker secret. Set `VITE_COUNTS_URL` to your own metrics Worker origin before building Studio.

To read your own report, set `COUNTS_URL` to that HTTPS origin and `REPORT_KEY` in your local shell. Run `npm run metrics`. Keep the report key out of frontend settings and Git.

## Feedback and contributions

[Open an issue](https://github.com/coob113/spectator-view/issues) with your glasses model, browser, steps to reproduce and expected behavior. Leave out PINs, tokens, private messages and identifiable recordings. For sensitive reports use [hi@spectatorview.com](mailto:hi@spectatorview.com). For code changes, include a test and mention which devices you tried.

## Credits and license

Made with ♥ by [Volodymyr](https://x.com/V_Kurbatov) and [Pavlo](https://x.com/pt_pavlo).

Original code is available under the [MIT license](LICENSE). See [third-party notices](docs/THIRD_PARTY.md) for bundled libraries, models and assets.
