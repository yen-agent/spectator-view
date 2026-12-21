import { pairing, tracking, layers } from "./illustrations";
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const logo = svg(
  '<path d="M2 7V3h5m10 0h5v4M2 17v4h5m10 0h5v-4"/><ellipse cx="12" cy="12" rx="7.5" ry="4.8"/><circle cx="12" cy="12" r="1.9" fill="currentColor"/>',
);
const arrow = svg('<path d="M4 12h16m-7-7 7 7-7 7"/>');
const camera = svg(
  '<path d="M3 6h4l2-3h6l2 3h4v14H3z"/><circle cx="12" cy="13" r="4"/>',
);
const iconGlasses = svg(
  '<rect x="2" y="8.5" width="8.5" height="7" rx="3.2"/><rect x="13.5" y="8.5" width="8.5" height="7" rx="3.2"/><path d="M10.5 11.2q1.5-1.4 3 0M2 10.5 1 8.5m21 2 1-2"/>',
);
const flip = svg(
  '<path d="M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5"/>',
);
const mic = svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>');
const film = svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3"/>');
const chevron = svg('<path d="m7 10 5 5 5-5"/>');
const panel = svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h6M7 14h10"/>');
const dots = svg('<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>');
const clock = svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>');
const swatch = (color: string, label: string, checked = false) =>
  `<label class="swatch" title="${label}"><input type="radio" name="tint-color" value="${color}" ${checked ? "checked" : ""}><i style="--c:${color}"></i><span>${label}</span></label>`;
const check = (id: string, label: string, checked = false) =>
  `<label class="check"><input type="checkbox" id="${id}" ${checked ? "checked" : ""}>${label}</label>`;
const range = (
  id: string,
  label: string,
  min: number,
  max: number,
  value: number,
  step = 0.01,
) =>
  `<label class="range">${label}<output id="${id}-value"></output><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
export const template = `
<header><button class="brand" id="home">${logo}<span>Spectator <em>View</em></span></button>
<nav><button id="library" hidden>Takes</button><a class="guide" href="/integration" target="_blank" rel="noopener">Developer guide ↗</a>
<button id="disconnect" hidden>Disconnect</button></nav></header>
<main id="landing">
<section class="hero"><div class="copy">
<h1>Show people<br>what you <em>see.</em></h1>
<p>Record a smart glasses demo with you and your app in the same shot.</p>
<div class="cta"><button class="primary" id="start">Connect glasses ${arrow}</button><a href="/integration#try-view" target="_blank" rel="noopener">Try the demo ↗</a></div>
<div class="support">${iconGlasses} <span>We now support <strong>Even G2</strong> and <strong>Meta Ray-Ban Display</strong>.<br>More models may follow.</span></div>
</div>
<figure id="showcase" hidden></figure></section>
<section class="steps" aria-label="How Spectator View works">
<div>${pairing}<h2>Pair with a PIN</h2><p>Open a supported app on your glasses. Enter the four-digit PIN here.</p></div>
<div>${tracking}<h2>Record your walkthrough</h2><p>Explain your app as you use it. Viewers see the display move with you.</p></div>
<div>${layers}<h2>Share your take</h2><p>Share the finished video or save the camera footage and 3D overlay separately.</p></div>
</section>
</main>
<main id="setup" hidden>
<button class="subtle" id="back">← Back</button>
<div class="setup-grid">
<section class="setup-copy"><h1>Connect glasses</h1>
<p>Open an app with Spectator View built in to get a PIN. <a href="/integration#try-view" target="_blank" rel="noopener">Try the demo ↗</a></p>
<label id="setup-device" hidden>Camera<select id="setup-camera"></select></label>
<form id="pairing"><label id="relay" for="pin">PIN from your glasses</label>
<div class="pin-row"><input id="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="4" placeholder="••••"><button id="connect" class="primary" disabled>Enter Studio ${arrow}</button></div></form>
<p id="setup-note" role="status"></p><button id="retry-setup" class="link" hidden type="button">Retry face tracking</button>
<p class="setup-alt"><button type="button" class="link" id="display-only">No camera? Record the display only</button><select id="mode" hidden><option value="face">Face overlay</option><option value="display">Display only</option></select></p>
<p class="hint">Your video stays in this browser.</p>
</section>
<div id="setup-monitor"><button type="button" class="camera-off" id="camera">${camera}<span>Turn on camera</span></button><div class="cam-controls" id="setup-cam" hidden><div class="lens" id="setup-lens" role="group" aria-label="Zoom" hidden></div><button type="button" id="setup-flip" aria-label="Switch camera" title="Switch camera">${flip}</button></div></div>
</div>
</main>
<main id="studio" hidden>
<section class="workspace">
<div class="bar"><span class="eyebrow" id="link"><i></i><span id="platform">Studio</span><span id="session-state">Connecting</span></span><span class="keys" id="keys">Space to record</span></div>
<div id="monitor"><div class="stage">
<canvas id="output" width="1280" height="720" aria-label="Live view. Drag to move the display or pinch to resize."></canvas>
<div class="topline"><span id="tracking">Camera off</span><span class="rec-chip"><strong id="elapsed">00:00</strong><span id="limit-label"></span></span></div>
<div class="bottomline"><span id="take-state">PREVIEW</span><meter id="meter" min="0" max="1" value="0" aria-label="Microphone level" hidden></meter><span id="resolution">1280 × 720</span></div>
<div id="limit" aria-hidden="true"><i></i></div>
<div id="saving" hidden><span class="spinner" aria-hidden="true"></span><span>Saving take…</span></div>
<div id="count" hidden></div></div></div>
<div class="transport">
<div class="side lead">
<button id="flip" aria-label="Switch camera" title="Switch camera">${flip}<span>Flip</span></button>
<details class="pop" name="studio-pop" id="devices"><summary title="Camera settings" aria-label="Camera settings">${camera}<span class="meta" id="camera-meta"></span></summary>
<div class="panel controls" role="group" aria-label="Camera"><h2>Camera</h2>
<div class="device-row"><label><span class="sr-only">Camera</span><select id="camera-device" aria-describedby="camera-meta"><option value="">Default camera</option></select></label><div class="lens" id="camera-lens" role="group" aria-label="Zoom" hidden></div>
<video id="camera-thumb" muted playsinline aria-label="Camera preview"></video></div>
${range("tint", "Darken camera", 0, 0.8, 0.25)}
<fieldset class="swatches"><legend class="sr-only">Tint colour</legend>
${swatch("#000000", "Dim", true)}${swatch("#16301a", "Lens green")}${swatch("#0c1a33", "Night blue")}${swatch("#3a2410", "Warm")}
</fieldset>
${check("mirror", "Mirror camera", true)}</div></details>
<div class="split"><button id="mic-toggle" aria-pressed="false" title="Microphone">${mic}<span>Mic off</span></button><details class="pop" name="studio-pop" id="sound"><summary title="Sound settings" aria-label="Sound settings">${chevron}<span class="meta" id="audio-meta">Off</span></summary>
<div class="panel controls" role="group" aria-label="Sound"><h2>Sound</h2>
${check("audio", "Record narration")}
<div id="mic-row"><label>Studio mic<select id="mic-device"><option value="">This device</option></select></label>
<div class="level" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="mic-level"><i></i></div></div>
${check("app-audio", "Include app sounds")}
<div id="levels" hidden>${range("mic-volume", "Microphone volume", 0, 1, 1)}${range("app-volume", "App sounds", 0, 1, 0.65)}</div></div></details></div>
</div>
<div class="core"><button id="record" disabled aria-keyshortcuts="Space" title="Record (Space)"><i></i> Record</button><button id="adjust" hidden>Adjust</button><button id="stop" hidden aria-keyshortcuts="Space" title="Stop (Space)"><i></i> Stop</button>
<div id="stop-ask" role="group" aria-labelledby="stop-ask-label" hidden><span id="stop-ask-label">Stop this take?</span><button id="stop-keep">Keep recording</button><button id="stop-confirm"><i></i> Stop and save</button></div></div>
<div class="side tail">
<details class="pop" name="studio-pop" id="framing"><summary title="Display">${panel}<span class="label">Display</span></summary>
<div class="panel controls" role="group" aria-label="Display"><div class="bar"><h2>Display</h2><button class="subtle" id="recenter">Reset position</button></div>
<label id="view-label">Perspective<select id="perspective"><option value="wearer">Wearer POV</option><option value="audience">Audience</option></select></label>
${range("scale", "Size", 0.25, 4, 2)}
${range("distance", "Distance", 0, 3, 1.5)}
${range("tilt", "Tilt", -45, 45, 5, 1)}
${check("mirror-ui", "Flip display text")}
<p class="sr-only" id="mirror-hint">Reversed, as seen through the lens from the front. Turn off for readable text.</p>
<details><summary>Precise positioning</summary>
${range("offset-x", "Horizontal", -2, 2, 0)}
${range("offset-y", "Vertical", -2, 2, -0.3)}
${check("fixed", "Fixed overlay")}
<button type="button" class="link" id="retry-tracking" hidden>Retry face tracking</button>
<p class="hint" id="fixed-hint" hidden>The display stays put instead of following your face, so Perspective and Distance are off.</p>
${range("stability", "Stabilization", 0, 1, 0.65)}
</details>
<details id="look"><summary>Glow and blend</summary><label>Blend mode<select id="blend"><option value="screen">Screen</option><option value="add">Additive</option></select></label>${range("glow", "Glow", 0, 1, 0.4)}</details></div></details>
<details class="pop" name="studio-pop" id="options"><summary title="More settings" aria-label="More settings">${dots}<span class="meta" id="options-meta"></span></summary>
<div class="panel controls" role="group" aria-label="More settings"><h2>Recording</h2>
<div class="pair">
<label>Orientation<select id="shape"><option value="wide">Landscape</option><option value="tall">Portrait</option></select></label>
<label>Resolution<select id="quality">
<option value="auto">Auto</option>
<option value="720">720p</option>
<option value="1080">1080p</option>
<option value="2160">4K UHD</option>
</select></label></div>
<label><span id="quality-title">Quality</span><select id="compression">
<option value="balanced">Balanced</option>
<option value="high">High</option>
</select></label>
<p class="hint" id="source-size"></p>
${check("finish-local", "Also render a high-quality video", true)}
${check("power-preview", "Low power preview")}
<p class="hint" id="finish-hint"></p>
${check("timer", "3-second countdown")}${check("layers", "Separate camera and overlay files")}
<p class="sr-only" id="layer-hint">Two extra silent videos: the camera alone, and the 3D overlay on black, for editing.</p>
<p class="hint" id="take-estimate"></p>
<details id="sync-panel"><summary>${clock} Fine-tune sync <span id="sync-mode">Auto</span></summary>
${range("delay", "Delay", -800, 800, 0, 10)}<div class="ends"><span>Delay display</span><span>Delay camera</span></div>
<button id="buffer" hidden>Restore automatic sync</button></details>
<details class="diagnostics"><summary>Connection details</summary><div id="frames"></div><div id="rates"></div><div id="timing"></div><canvas id="mirror-preview" aria-label="Source display" width="576" height="288"></canvas></details></div></details>
</div>
</div>
<p id="guide-line" aria-live="polite"></p>
<p id="notice" role="status"></p>
</section>
</main>
<dialog id="takes" aria-labelledby="takes-title" closedby="any"><div class="bar"><h1 id="takes-title">Takes</h1><button>Close</button></div><video controls controlslist="nodownload" playsinline></video><p class="hint" role="status"></p><section></section></dialog>
<footer id="site-footer"><button class="subtle" id="privacy">Privacy</button></footer>
<dialog id="privacy-dialog"><div class="bar"><h2>Privacy</h2><button>Close</button></div>
<p>Camera footage, face tracking data and narration stay in your browser. Spectator View relays the app display and any app sounds you enable.</p>
<p>Takes are saved in this browser when storage is available. Save a copy before clearing site data. Delete a take here to remove the local copy.</p>
<p>High-quality export temporarily saves the original camera video, display frames and head position on this device. Studio removes those sources when it finishes or you cancel. If you close the tab, processing resumes next time you open Studio.</p>
<p>When you send feedback, the team receives your email address, message and any name you enter.</p>
${check("metrics", "Share anonymous usage counts")}
<p>Help us count connections, recordings and exports. These counts exclude media, PINs and user identifiers.</p></dialog>`;
