<a href="https://spectatorview.com/trailer.mp4">
  <picture>
    <source media="(prefers-reduced-motion: no-preference)" srcset="docs/images/trailer.webp">
    <img src="docs/images/trailer.jpg" width="100%" alt="Spectator View — Watch the 24-second trailer. A skier wearing smart glasses sees a trail map beside him.">
  </picture>
</a>

<p align="center">
  <a href="https://spectatorview.com/"><strong>Open Studio ↗</strong></a> &nbsp; · &nbsp;
  <a href="https://spectatorview.com/integration#try-view">Try the demos</a> &nbsp; · &nbsp;
  <a href="https://spectatorview.com/integration">Add to your app</a> &nbsp; · &nbsp;
  <a href="sdk/README.md">SDK guide</a>
</p>

**Spectator View** records you and your smart glasses app in the same shot. Film yourself with a phone or webcam and Studio places the display beside your face, following your head as you move. Anyone can watch the finished video without glasses.

[Watch the trailer](https://spectatorview.com/trailer.mp4) · [Recording guide](docs/RECORDING.md) · [Run locally](#run-locally) · [Self-host](#self-host)

## Try it without glasses

1. **Pair.** Open the [Even G2 demo](https://spectatorview.com/demo?platform=g2&record=1&v=2) or [Meta Ray-Ban Display demo](https://spectatorview.com/demo?platform=mrbd&record=1) in a second window. In [Studio](https://spectatorview.com/), select **Connect glasses** and enter the four-digit PIN. You can choose **Record the display only** to skip the camera.
2. **Frame your shot.** Move the display, change its size and angle, or add a glow. Press **Record** when you’re ready. Use the arrow keys in the demo window to trigger inputs. Keep Studio visible while recording.
3. **Save a take.** Stop recording, then open **Takes** to share a small copy or save the high-quality render when it’s ready. You can record another take without pairing again.

| Adjust the display | Choose your take |
| :---: | :---: |
| [![Studio showing the display size, distance and tilt controls beside the wearer](docs/images/framing.jpg)](docs/images/framing.jpg) | [![Takes showing a pool game recording with Small and High quality downloads](docs/images/takes.jpg)](docs/images/takes.jpg) |

With glasses, [scan the QR code for your device](https://spectatorview.com/integration#try-view). You can narrate the walkthrough, include app sounds and save the camera and projected overlay as separate video files.

## Add recording to your app

Use the [integration prompt](https://spectatorview.com/integration) with your coding agent, or install the plugin in an app you control.

```sh
npm install https://spectatorview.com/downloads/spectator-plugin-0.6.3.tgz
```

| [Even G2](sdk/README.md#even-g2) | [Meta Ray-Ban Display](sdk/README.md#meta-ray-ban-display) |
| :--- | :--- |
| ![Even G2 showing a green Sea Battle board beside a player](docs/images/even-g2.jpg) | ![Meta Ray-Ban Display showing a pool table as the player makes a hand gesture](docs/images/ray-ban.jpg) |
| `spectator-plugin/g2` reconstructs text, lists and images from accepted Even Hub display commands. | `spectator-plugin/mrbd` captures the app’s HTML or canvas, including supported overlays. |

Open the integrated app with `?record=1` to show a pairing PIN. A normal launch goes straight to the app. System menus and other apps are outside the plugin’s scope. Native text and display timing may differ from what appears on the lenses.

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

[Deploy Studio and the relay](docs/SELF_HOSTING.md) on your own infrastructure with the optional feedback and usage-count services. The [source ZIP](https://github.com/coob113/spectator-view/archive/refs/heads/main.zip) includes the demo apps, SDK, tracking model and tests.

## Feedback and contributions

[Open an issue](https://github.com/coob113/spectator-view/issues) with your glasses model, browser, steps to reproduce and expected behavior. Leave out PINs, tokens, private messages and identifiable recordings. For sensitive reports use [hi@spectatorview.com](mailto:hi@spectatorview.com). For code changes, include a test and mention which devices you tried.

## Credits and license

Made with ♥ by [Volodymyr](https://x.com/V_Kurbatov) and [Pavlo](https://x.com/pt_pavlo).

The [MIT license](LICENSE) covers the original code. See [asset credits and licenses](docs/THIRD_PARTY.md) for libraries, models, screenshots and footage.
