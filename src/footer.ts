import "./footer.css";

const creators = [
  ["Volodymyr", "https://x.com/V_Kurbatov"],
  ["Pavlo", "https://x.com/pt_pavlo"],
] as const;
const authorLinks = creators.map(
  ([name, url]) =>
    `<a href="${url}" rel="noopener noreferrer" target="_blank">${name}</a>`,
);
const heart = `<svg role="img" aria-label="love" viewBox="0 0 24 24" fill="currentColor"><path d="M12 21S2 15 2 8.5a5.5 5.5 0 0 1 10-3.1A5.5 5.5 0 0 1 22 8.5C22 15 12 21 12 21Z"/></svg>`;
const chat = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4z"/><path d="M8 9h8m-8 4h5"/></svg>`;

export function mountFooter() {
  const footer = document.getElementById("site-footer")!;
  footer.insertAdjacentHTML(
    "afterbegin",
    `
 <div class="credit">Made with ${heart} by ${authorLinks.join(" and ")}</div>
 <button type="button" class="contact-link" id="feedback" aria-haspopup="dialog">${chat} Send feedback</button>
 <a href="https://github.com/coob113/spectator-view" target="_blank" rel="noopener noreferrer">GitHub ↗</a>
 <a href="/downloads/spectator-source.zip" download="spectator-view-source.zip">Source ZIP ↓</a>`,
  );
  const endpoint =
    import.meta.env.VITE_FEEDBACK_URL ||
    (import.meta.env.DEV ? "http://localhost:8794/feedback" : "");
  const dialog = document.createElement("dialog");
  dialog.id = "feedback-dialog";
  dialog.setAttribute("aria-labelledby", "feedback-title");
  dialog.innerHTML = `
 <div class="feedback-heading"><h2 id="feedback-title">Send feedback</h2><button type="button" class="dismiss" aria-label="Close feedback">×</button></div>
 ${
   endpoint
     ? `<form method="post" id="feedback-form">
   <label>Email<input name="email" autocomplete="email" type="email" required maxlength="254" placeholder="you@example.com" autocapitalize="none" spellcheck="false"></label>
   <label>Name <span>(optional)</span><input name="name" autocomplete="name" maxlength="100"></label>
   <label>Message<textarea name="message" rows="5" required maxlength="4000" placeholder="What worked well? What could we improve?"></textarea></label>
   <p role="alert" id="feedback-error" hidden></p>
   <button type="submit">Send feedback</button>
 </form>
 <div id="feedback-sent" role="status" hidden>
   <p>Thanks for helping us improve Spectator View.</p>
   <button type="button">Done</button>
 </div>`
     : `<p>Contact ${authorLinks.join(" or ")} on X.</p>`
 }`;
  document.body.append(dialog);
  dialog.querySelector<HTMLButtonElement>(".dismiss")!.onclick = () =>
    dialog.close();
  footer.querySelector<HTMLButtonElement>("#feedback")!.onclick = () =>
    dialog.showModal();
  if (!endpoint) return;
  const form = dialog.querySelector<HTMLFormElement>("form")!;
  const email = form.querySelector<HTMLInputElement>("input[name=email]")!;
  const message = form.querySelector("textarea")!;
  const error = form.querySelector<HTMLParagraphElement>("[role=alert]")!;
  const submit = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const sent = dialog.querySelector<HTMLElement>("#feedback-sent")!;
  const done = sent.querySelector("button")!;
  const title = dialog.querySelector("h2")!;
  done.onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!sent.hidden) {
      title.textContent = "Send feedback";
      form.hidden = false;
      sent.hidden = true;
    }
  };
  form.oninput = () => {
    error.hidden = true;
    email.setCustomValidity("");
    message.setCustomValidity("");
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const data = new FormData(form);
    const text = message.value.trim();
    if (!text) message.setCustomValidity("Enter a message.");
    if (!email.value.split("@")[1]?.includes("."))
      email.setCustomValidity("Enter a complete email address.");
    if (!form.reportValidity()) return;
    const fields = form.querySelectorAll("input,textarea,button");
    error.hidden = true;
    fields.forEach((field) => field.setAttribute("disabled", ""));
    submit.textContent = "Sending…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.value.trim(),
          name: String(data.get("name") ?? "").trim(),
          message: text,
        }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: controller.signal,
      });
      if (response.status !== 204) {
        error.textContent =
          response.status === 429
            ? "Please wait a minute before trying again."
            : response.status === 400
              ? "Check your email address and message."
              : "Couldn’t send your feedback. Please try again.";
        error.hidden = false;
        return;
      }
      form.reset();
      if (dialog.open) {
        form.hidden = true;
        title.textContent = "Feedback sent";
        sent.hidden = false;
        done.focus();
      }
    } catch {
      error.textContent =
        "Couldn’t confirm delivery. Check your connection and try again.";
      error.hidden = false;
    } finally {
      clearTimeout(timeout);
      fields.forEach((field) => field.removeAttribute("disabled"));
      submit.textContent = "Send feedback";
    }
  };
}
