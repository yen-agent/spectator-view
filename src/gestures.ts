import type { Composite } from "./composite";
export function gestures(canvas: HTMLCanvasElement, composite: Composite) {
  const pointers = new Map<number, { x: number; y: number }>();
  function measure() {
    const [a, b] = [...pointers.values()];
    return b
      ? {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          d: Math.hypot(a.x - b.x, a.y - b.y),
        }
      : { ...a, d: 0 };
  }
  const input = (key: string) =>
    document.getElementById(key) as HTMLInputElement;
  function set(key: string, value: number) {
    const field = input(key);
    field.value = String(value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  let x = 0,
    y = 0,
    scale = 0;
  canvas.onpointerdown = (e) => {
    if (pointers.size >= 2 || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    x = Number(input("offset-x").value);
    y = Number(input("offset-y").value);
    scale = Number(input("scale").value);
  };
  canvas.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = measure();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = measure(),
      r = canvas.getBoundingClientRect();
    const dx = ((now.x - prev.x) * canvas.width) / r.width,
      dy = ((now.y - prev.y) * canvas.height) / r.height;
    const [a, b, c, d] = composite.basis,
      det = a * d - b * c;
    if (Math.abs(det) > 10) {
      x = Math.max(-2, Math.min(2, x + (dx * d - dy * c) / det));
      y = Math.max(-2, Math.min(2, y + (dy * a - dx * b) / det));
      set("offset-x", x);
      set("offset-y", y);
    }
    if (prev.d > 1 && now.d > 1) {
      scale = Math.max(0.25, Math.min(4, (scale * now.d) / prev.d));
      set("scale", scale);
    }
  };
  // Trackpad pinch (ctrl+wheel) resizes the display. A plain wheel only does
  // while the Display settings are open; otherwise it scrolls the page, so
  // scrolling past the preview never resizes the display by accident.
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !document.querySelector("#framing[open]")) return;
      e.preventDefault();
      const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const next = Math.max(0.25, Math.min(4, Number(input("scale").value) * k));
      set("scale", Math.round(next * 100) / 100);
      input("scale").dispatchEvent(new Event("change", { bubbles: true }));
    },
    { passive: false },
  );
  canvas.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId);
  };
}
