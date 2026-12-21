import "./showcase.css";

// Only bundle the approved pairs. Self-hosted builds can omit the media.
const media = import.meta.glob<string>(
  "../media/{gestures,sea-battle,02-gestures,03-victory,04-night,05-ski,09-pinch,10-loss,12-fleet,13-angle,14-orbit}-demo.{mp4,jpg}",
  { eager: true, query: "?url", import: "default" },
);
const examples = [
  { id: "gestures", name: "Spectator View gestures", position: "56%" },
  { id: "sea-battle", name: "Sea Battle", position: "39%" },
  { id: "02-gestures", name: "Spectator View swipe controls" },
  { id: "03-victory", name: "Sea Battle victory" },
  { id: "04-night", name: "Whistle Hero in flight" },
  { id: "05-ski", name: "Ski map on the slopes" },
  { id: "09-pinch", name: "Pool pinch shot" },
  { id: "10-loss", name: "Sea Battle ship loss" },
  { id: "12-fleet", name: "Sea Battle fleet" },
  { id: "13-angle", name: "Pool from a side angle" },
  { id: "14-orbit", name: "Orbit gameplay" },
];

export function mountShowcase(root: HTMLElement) {
  const clips = examples.flatMap(({ id, name, position }) => {
    const src = media[`../media/${id}-demo.mp4`];
    const poster = media[`../media/${id}-demo.jpg`];
    return src && poster ? [{ name, position, src, poster }] : [];
  });
  if (!clips.length) return;

  // Shuffle once per visit. Back always returns to the preceding video.
  for (let i = clips.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [clips[i], clips[j]] = [clips[j], clips[i]];
  }

  root.hidden = false;
  root.setAttribute("role", "region");
  root.setAttribute("aria-roledescription", "carousel");
  root.setAttribute("aria-label", "Smart glasses examples");
  root.insertAdjacentHTML(
    "beforeend",
    `<div class="showcase-controls">
      <button type="button" class="playback" aria-label="Pause carousel">
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path class="pause-icon" d="M6 4h4v16H6zm8 0h4v16h-4z"/>
          <path class="play-icon" d="M6 4l14 8-14 8z"/>
        </svg>
      </button>
      <span class="showcase-index" aria-hidden="true"></span>
      <div class="showcase-markers">
        ${clips.map(({ name }) => `<button type="button" class="marker" aria-label="Show ${name} video"></button>`).join("")}
      </div>
      <div class="directions">
        <button type="button" aria-label="Previous example"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
        <button type="button" aria-label="Next example"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
    </div>`,
  );

  const controls = root.querySelector<HTMLElement>(".showcase-controls")!;
  const playback = controls.querySelector<HTMLButtonElement>(".playback")!;
  const markers = Array.from(
    controls.querySelectorAll<HTMLButtonElement>(".marker"),
  );
  const index = controls.querySelector<HTMLElement>(".showcase-index")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let paused = reduced.matches;
  let visible = false;
  let current = 0;
  let video: HTMLVideoElement;
  const nextPoster = new Image();

  function sync() {
    root.classList.toggle("paused", paused);
    playback.setAttribute(
      "aria-label",
      paused ? "Play carousel" : "Pause carousel",
    );
    if (paused || !visible || document.hidden || root.hidden) {
      video.pause();
      return;
    }
    const active = video;
    if (!active.src) active.src = clips[current].src;
    active.play().catch((error) => {
      if (
        error.name === "AbortError" ||
        active !== video ||
        !visible ||
        document.hidden ||
        active.error
      )
        return;
      // Power-saving modes may require a tap. Leave the poster and play control.
      paused = true;
      sync();
    });
  }

  function show(next: number) {
    if (markers[next].hidden) return;
    // Keep only one decoder alive, including on long-running mobile sessions.
    if (video) {
      video.onended = video.onerror = video.ontimeupdate = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.remove();
    }
    current = next;
    const clip = clips[current];
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "none";
    video.poster = clip.poster;
    if (clip.position) video.style.objectPosition = clip.position + " center";
    const available = markers.filter((marker) => !marker.hidden);
    const number = available.indexOf(markers[current]) + 1;
    const total = available.length;
    index.textContent =
      String(number).padStart(2, "0") + " / " + String(total).padStart(2, "0");
    root.classList.toggle("single", total === 1);
    video.setAttribute("aria-label", `${clip.name}, ${number} of ${total}`);
    markers.forEach((marker, i) =>
      marker.setAttribute("aria-current", String(i === current)),
    );
    video.loop = total === 1;
    // Warm only the next still as playback nears the end. No extra video
    // downloads or decoders while the current example is playing.
    video.ontimeupdate = () => {
      if (
        total < 2 ||
        video.paused ||
        !(video.duration - video.currentTime < 1.5)
      )
        return;
      video.ontimeupdate = null;
      const upcoming = available[number % total];
      nextPoster.src = clips[markers.indexOf(upcoming)].poster;
    };
    video.onended = () => move(1);
    video.onerror = () => {
      markers[current].hidden = true;
      move(1);
    };
    root.prepend(video);
    sync();
  }

  function move(direction: number) {
    for (let step = 1; step <= clips.length; step++) {
      const next = (current + direction * step + clips.length) % clips.length;
      if (!markers[next].hidden) return show(next);
    }
    // No playable media. Keep the rest of the landing page usable.
    root.hidden = true;
  }
  playback.onclick = () => {
    paused = !paused;
    sync();
  };
  markers.forEach((marker, i) => (marker.onclick = () => show(i)));
  controls
    .querySelectorAll(".directions button")
    .forEach((button, i) =>
      button.addEventListener("click", () => move(i ? 1 : -1)),
    );
  root.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    move(event.key === "ArrowRight" ? 1 : -1);
  });
  let touch: { x: number; y: number } | undefined;
  root.addEventListener(
    "touchstart",
    (event) => {
      const point = event.touches[0];
      touch =
        event.touches.length === 1 && !controls.contains(event.target as Node)
          ? { x: point.clientX, y: point.clientY }
          : undefined;
    },
    { passive: true },
  );
  root.addEventListener("touchcancel", () => {
    touch = undefined;
  });
  root.addEventListener(
    "touchend",
    (event) => {
      if (!touch) return;
      const point = event.changedTouches[0];
      const dx = point.clientX - touch.x,
        dy = Math.abs(point.clientY - touch.y);
      touch = undefined;
      if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * dy) move(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );
  reduced.addEventListener("change", () => {
    paused = reduced.matches;
    sync();
  });
  document.addEventListener("visibilitychange", sync);
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.25;
      sync();
    },
    { threshold: 0.25 },
  ).observe(root);
  show(0);
}
