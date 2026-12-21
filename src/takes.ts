import type { Recording, Clip, Take } from "./recording";
export const duration = (s: number) => {
  // Floor like the recording timer and the video player, so all three agree.
  const n = Math.max(0, Math.floor(s));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
};
const megabytes = (bytes: number) =>
  bytes < 100000
    ? Math.max(1, Math.round(bytes / 1000)) + " KB"
    : bytes >= 1e9
      ? (bytes / 1e9).toFixed(2) + " GB"
      : (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0) + " MB";
const pad = (id: number) => String(id).padStart(2, "0");
const recordingTime = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const isLayer = (clip: Clip) =>
  clip.label === "Camera" || clip.label === "3D overlay";
const isHigh = (clip: Clip) => clip.label.startsWith("High quality");
const size = (t: Take) => t.clips.reduce((n, c) => n + c.file.size, 0);
export function describe(t: Take) {
  return duration(t.seconds) + " · " + megabytes(size(t));
}
export function library(
  recording: Recording,
  metric: (event: "download" | "share") => void,
) {
  const modal = document.querySelector<HTMLDialogElement>("#takes")!,
    video = modal.querySelector("video")!,
    list = modal.querySelector("section")!,
    note = modal.querySelector("p")!;
  const toggle = document.querySelector<HTMLButtonElement>("#library")!;
  const ask = document.createElement("dialog");
  ask.id = "delete-take";
  ask.setAttribute("aria-labelledby", "delete-take-title");
  ask.innerHTML = `<h1 id="delete-take-title"></h1><p>The video is removed from this browser. Copies saved elsewhere are unaffected.</p><form method="dialog" class="ask-row"><button value="cancel" autofocus>Keep</button><button value="delete" class="danger">Delete</button></form>`;
  document.body.append(ask);
  let pending: Take | undefined;
  ask.addEventListener("close", () => {
    const take = pending;
    pending = undefined;
    if (ask.returnValue === "delete" && take) {
      recording.discard(take);
      if (!recording.takes.length && modal.open) modal.close();
      else if (modal.open) render();
    }
    ask.returnValue = "";
  });
  function remove(t: Take) {
    pending = t;
    ask.querySelector("h1")!.textContent = "Delete take " + pad(t.id) + "?";
    ask.querySelector("p")!.textContent =
      "Recorded " +
      recordingTime.format(t.startedAt) +
      ". Copies saved elsewhere are unaffected.";
    ask.showModal();
  }
  function action(text: string, fn: () => void, label?: string) {
    const button = document.createElement("button");
    button.textContent = text;
    if (label) button.setAttribute("aria-label", label);
    button.onclick = fn;
    return button;
  }
  let expanded: HTMLButtonElement | undefined;
  function collapse(focus = false) {
    if (!expanded) return;
    expanded.setAttribute("aria-expanded", "false");
    document.getElementById(expanded.getAttribute("aria-controls")!)!.hidden =
      true;
    if (focus) expanded.focus();
    expanded = undefined;
  }
  modal.addEventListener("cancel", (event) => {
    if (!expanded) return;
    event.preventDefault();
    collapse(true);
  });
  modal.addEventListener("click", (event) => {
    if (!(event.target as Element).closest(".take-toggle,.take-choices"))
      collapse();
  });

  function layerChoices(row: HTMLElement, take: Take) {
    const group = document.createElement("div");
    group.id = "take-layers-" + take.key;
    group.className = "take-choices take-layers";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Layers for take " + take.id);
    group.hidden = true;
    const trigger = action("Layers", () => {
      const wasOpen = trigger === expanded;
      collapse();
      if (wasOpen) return;
      expanded = trigger;
      trigger.setAttribute("aria-expanded", "true");
      group.hidden = false;
      group.scrollIntoView({ block: "nearest" });
    });
    trigger.className = "take-toggle";
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", group.id);
    trigger.insertAdjacentHTML(
      "beforeend",
      '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>',
    );
    row.append(trigger, group);
    return group;
  }

  function saved(take: Take, clip: Clip, button: HTMLButtonElement) {
    recording.markSaved(take, clip);
    button.classList.add("done");
  }
  function download(take: Take, clip: Clip, button: HTMLButtonElement) {
    // Keep Layers open so both exports can be saved in succession.
    if (!isLayer(clip)) collapse();
    const a = document.createElement("a");
    a.href = clip.url;
    a.download = clip.file.name;
    a.click();
    metric("download");
    note.textContent = "Download started · " + clip.file.name;
    saved(take, clip, button);
  }
  function shareData(file: File): ShareData | undefined {
    // Native share sheets can reject MediaRecorder's codec parameters.
    try {
      if (!navigator.share || !navigator.canShare) return;
      const type = file.type.split(";")[0];
      const data = {
        files: [
          type === file.type
            ? file
            : new File([file], file.name, {
                type,
                lastModified: file.lastModified,
              }),
        ],
      };
      if (navigator.canShare(data)) return data;
    } catch {
      // File sharing is optional. Saving locally remains available.
    }
  }
  async function share(
    take: Take,
    clip: Clip,
    button: HTMLButtonElement,
    data: ShareData,
  ) {
    collapse(isLayer(clip));
    try {
      await navigator.share(data);
    } catch (error) {
      if ((error as Error).name !== "AbortError") download(take, clip, button);
      return;
    }
    metric("share");
    note.textContent = "Shared " + clip.file.name;
    saved(take, clip, button);
  }
  function preview(clip: Clip) {
    video.src = clip.url;
    video.controls = true;
    // Mark the take that is in the player.
    for (const row of list.querySelectorAll<HTMLElement>("article"))
      row.toggleAttribute("aria-current", row.dataset.url === clip.url);
  }
  function choice(t: Take, clip: Clip) {
    const high = isHigh(clip);
    const label = isLayer(clip) ? clip.label : high ? "High quality" : "Small";
    const data = shareData(clip.file);
    const desktop = !matchMedia("(pointer: coarse)").matches;
    const button = action(
      label,
      () =>
        data ? void share(t, clip, button, data) : download(t, clip, button),
      label,
    );
    button.className = desktop ? "take-choice desktop-choice" : "take-choice";
    const detail = document.createElement("small");
    const resolution = high
      ? clip.label.split(" · ")[1]
      : Math.min(t.width, t.height) + "p";
    detail.textContent = [resolution, megabytes(clip.file.size)]
      .filter(Boolean)
      .join(" · ");
    button.append(detail);
    button.title =
      (data ? "Share " : "Download ") + label + " · " + detail.textContent;
    button.setAttribute("aria-description", button.title);
    if (clip.saved) button.classList.add("done");
    const saveIcon =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>';
    if (data && (desktop || !isLayer(clip)))
      button.insertAdjacentHTML(
        "beforeend",
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M7 10H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"/></svg>',
      );
    if (!desktop) {
      if (!data && !isLayer(clip))
        button.insertAdjacentHTML("beforeend", saveIcon);
      return button;
    }
    // A desktop with no share sheet gets a single full-width download
    // target. Otherwise keep a distinct one-click save beside Share.
    const saveLabel = saveIcon + "<span>Download</span>";
    if (!data) {
      button.insertAdjacentHTML(
        "beforeend",
        '<span class="take-save">' + saveLabel + "</span>",
      );
      return button;
    }
    const group = document.createElement("div");
    group.className = "take-file";
    const save = action(
      "",
      () => download(t, clip, button),
      "Download " + label,
    );
    save.className = "take-save";
    save.title = "Download " + label + " · " + detail.textContent;
    save.innerHTML = saveLabel;
    group.append(button, save);
    return group;
  }
  const jobs = new Map<Take, { block: HTMLElement; versions: HTMLElement }>();
  function updateJobs() {
    for (const [t, { block, versions }] of jobs) {
      if (!t.replay) {
        const ready = t.clips.find(isHigh);
        if (ready) versions.append(choice(t, ready));
        block.remove();
        jobs.delete(t);
        continue;
      }
      const percent = t.renderProgress ?? 0;
      const label =
        percent < 0
          ? "High quality unavailable"
          : t.recovery
            ? "Receiving display frames…" +
              (t.recovery.count ? " " + t.recovery.count : "")
            : percent === 0
              ? "Preparing high quality…"
              : "Rendering · " + percent + "%";
      if (block.dataset.label === label) continue;
      block.dataset.label = label;
      const progress = block.querySelector("progress");
      if (progress && percent >= 0) {
        block.querySelector("span")!.textContent = label;
        if (t.recovery) progress.removeAttribute("value");
        else progress.value = percent;
        continue;
      }
      const status = document.createElement("span");
      status.textContent = label;
      block.replaceChildren(status);
      if (percent < 0)
        block.append(action("Retry", () => recording.exports.enqueue(t)));
      else {
        const meter = document.createElement("progress");
        meter.max = 100;
        if (!t.recovery) meter.value = percent;
        meter.setAttribute("aria-label", "Rendering take " + t.id);
        block.append(meter);
      }
      block.append(
        action(
          "Cancel",
          () => recording.cancelExport(t),
          "Cancel high-quality export for take " + t.id,
        ),
      );
    }
  }
  function render(focus?: Take) {
    collapse();
    jobs.clear();
    list.replaceChildren();
    note.textContent = recording.unsaved
      ? "Some takes are temporary. Save or share them before closing this tab."
      : "Takes are stored in this browser.";
    for (const t of recording.takes) {
      const row = document.createElement("article");
      row.dataset.url = t.clips[0].url;
      const name = action("", () => preview(t.clips[0]));
      name.className = "take-name";
      const info = document.createElement("span");
      info.className = "take-info";
      const title = document.createElement("span");
      const time = document.createElement("time");
      time.dateTime = new Date(t.startedAt).toISOString();
      time.textContent = recordingTime.format(t.startedAt);
      title.append("Take " + pad(t.id) + " · ", time);
      const meta = document.createElement("small");
      meta.textContent =
        duration(t.seconds) + " · " + t.width + " × " + t.height;
      info.append(title, meta);
      name.append(info);
      row.append(name);
      const layers = t.clips.filter(isLayer);
      if (layers.length) {
        const group = layerChoices(row, t);
        for (const clip of layers) group.append(choice(t, clip));
      }
      row.append(action("Delete", () => remove(t), "Delete take " + t.id));
      const videos = t.clips.filter((c) => !isLayer(c));
      if (videos.length) {
        const versions = document.createElement("div");
        versions.className = "take-choices take-versions";
        versions.setAttribute("role", "group");
        versions.setAttribute("aria-label", "Video versions for take " + t.id);
        row.append(versions);
        for (const clip of videos) versions.append(choice(t, clip));
        if (t.replay) {
          const block = document.createElement("div");
          block.className = "export-job";
          jobs.set(t, { block, versions });
          row.append(block);
        }
      }
      list.append(row);
    }
    updateJobs();
    const first = focus ?? recording.takes[0];
    if (first) preview(first.clips[0]);
  }
  function open(focus?: Take) {
    render(focus);
    modal.showModal();
  }
  toggle.onclick = () => open();
  modal.onclose = () => {
    collapse();
    jobs.clear();
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
  modal.querySelector("button")!.onclick = () => modal.close();
  // The takes button sits beside Record, like a camera's gallery: the
  // latest take's poster, the count, and a one-time pop when a take lands.
  const poster = document.createElement("img");
  poster.alt = "";
  poster.className = "poster";
  const label = document.createElement("span");
  toggle.replaceChildren(poster, label);
  let latest = "";
  return () => {
    if (modal.open) updateJobs();
    toggle.classList.toggle(
      "rendering",
      recording.takes.some((t) => !!t.replay && t.renderProgress !== -1),
    );
    toggle.hidden = !recording.takes.length;
    toggle.disabled = recording.busy;
    const text = "Takes (" + recording.takes.length + ")";
    if (label.textContent !== text) label.textContent = text;
    const t = recording.takes[0];
    const src = t?.poster || "";
    if (poster.getAttribute("src") !== src) {
      if (src) poster.src = src;
      else poster.removeAttribute("src");
    }
    poster.hidden = !src;
    const key = t ? t.key : "";
    if (key !== latest) {
      if (key && t?.fresh) {
        toggle.classList.remove("landed");
        void toggle.offsetWidth;
        toggle.classList.add("landed");
      }
      latest = key;
    }
  };
}
