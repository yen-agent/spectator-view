// First-visit coach marks: a ring around one control at a time with a short note.
export type TourStep = { target: string; title: string; text: string };

const KEY = "spectator-tour-v1";

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === "done";
  } catch {
    return true;
  }
}

export function startTour(steps: TourStep[]): void {
  const live = steps.filter((s) => visible(document.querySelector(s.target)));
  if (!live.length || document.querySelector(".tour") || navigator.webdriver) return;
  const root = document.createElement("div");
  root.className = "tour";
  root.innerHTML =
    '<div class="tour-ring"></div><div class="tour-note" role="dialog" aria-live="polite">' +
    '<p class="tour-step"></p><h2></h2><p class="tour-text"></p>' +
    '<div class="tour-actions"><button type="button" class="link tour-skip">Skip</button>' +
    '<button type="button" class="tour-next">Next</button></div></div>';
  document.body.append(root);
  const ring = root.querySelector<HTMLElement>(".tour-ring")!;
  const note = root.querySelector<HTMLElement>(".tour-note")!;
  const next = root.querySelector<HTMLButtonElement>(".tour-next")!;
  let i = 0;

  const place = () => {
    const el = document.querySelector<HTMLElement>(live[i].target);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 6;
    Object.assign(ring.style, {
      left: r.left - pad + "px",
      top: r.top - pad + "px",
      width: r.width + pad * 2 + "px",
      height: r.height + pad * 2 + "px",
    });
    const w = note.offsetWidth;
    const h = note.offsetHeight;
    const left = Math.min(
      Math.max(12, r.left + r.width / 2 - w / 2),
      innerWidth - w - 12,
    );
    const above = r.top - pad - 14 - h;
    const top = above > 12 ? above : r.bottom + pad + 14;
    note.style.left = left + "px";
    note.style.top = top + "px";
    note.classList.toggle("below", above <= 12);
    note.style.setProperty(
      "--arrow",
      Math.min(Math.max(18, r.left + r.width / 2 - left), w - 18) + "px",
    );
  };
  const show = () => {
    const s = live[i];
    root.querySelector(".tour-step")!.textContent = i + 1 + " of " + live.length;
    root.querySelector("h2")!.textContent = s.title;
    root.querySelector(".tour-text")!.textContent = s.text;
    next.textContent = i === live.length - 1 ? "Got it" : "Next";
    note.classList.remove("in");
    place();
    requestAnimationFrame(() => note.classList.add("in"));
    next.focus({ preventScroll: true });
  };
  let away = (_: PointerEvent) => {};
  const end = () => {
    try {
      localStorage.setItem(KEY, "done");
    } catch {}
    removeEventListener("resize", place);
    removeEventListener("scroll", place, true);
    removeEventListener("keydown", keys, true);
    removeEventListener("pointerdown", away, true);
    root.classList.add("out");
    setTimeout(() => root.remove(), 200);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") end();
    else if (e.key === "ArrowRight" && note.contains(document.activeElement)) step();
    else if ((e.key === " " || e.key === "Enter") && note.contains(document.activeElement)) {
      if (!e.repeat) (document.activeElement as HTMLElement).click();
    }
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const step = () => {
    if (++i >= live.length) end();
    else show();
  };
  next.onclick = step;
  root.querySelector<HTMLButtonElement>(".tour-skip")!.onclick = end;
  // Using the page ends the tour; the ring and dim never block a click.
  away = (e: PointerEvent) => {
    if (!note.contains(e.target as Node)) end();
  };
  addEventListener("resize", place);
  addEventListener("scroll", place, true);
  addEventListener("keydown", keys, true);
  addEventListener("pointerdown", away, true);
  show();
}

function visible(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}
