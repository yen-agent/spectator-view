// Explanatory artwork shares the navigation arrow and viewfinder from the preview.
const illustration = (content: string) =>
  `<svg class="diagram" viewBox="0 0 112 72" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;

export const pairing = illustration(`
  <path class="muted" d="M7 24 18 11c2-2 4-2 7-2h10m52 15L76 11c-2-2-4-2-7-2H59"/>
  <path d="M4 23q18-6 39 0h8q21-6 39 0l-1 6-3 2-3 12q-2 7-15 7t-16-9l-2-8q-3-3-6 0l-2 8q-3 9-16 9T11 43L8 31l-3-2Z"/>
  <path class="muted" d="M13 27q11-4 26 0l-2 11q-1 7-11 7t-11-6Zm41 0q15-4 26 0l-2 12q-1 6-11 6t-11-7Z"/>
  <rect x="44" y="40" width="62" height="25" rx="7" class="cutout accent"/>
  <g fill="currentColor" class="accent"><circle cx="57" cy="52.5" r="1.7"/><circle cx="69" cy="52.5" r="1.7"/><circle cx="81" cy="52.5" r="1.7"/><circle cx="93" cy="52.5" r="1.7"/></g>`);

export const tracking = illustration(`
  <path class="muted" d="M6 17V6h11m66 0h11v7M6 53v11h11m66 0h11V53"/>
  <path d="M17 60q2-6 9-8l7-3v-6a20 20 0 0 1-7-16q0-15 15-15c8 0 13 5 13 15l4 7-4 1-1 7q-1 5-9 4v4l10 4q6 2 7 6"/>
  <path d="m35 27 19-2-1 6q-6 2-10-4m-9 5q-4-6-1-6"/>
  <path class="muted" stroke-dasharray="2 4" d="m59 25 10-4m-9 11 9 5"/>
  <path class="accent" fill="currentColor" fill-opacity=".08" d="m69 13 37 6v24l-37 5Z"/>
  <path class="accent" stroke-width="2.8" d="M79 39v-7q0-4 4-4h12m-5-5 5 5-5 5"/>`);

export const layers = illustration(`
  <g class="muted"><path d="M6 15V10q0-4 4-4h55q4 0 4 4v5M6 15v23q0 4 4 4h12"/><path d="M14 30h6m-6 5h4"/></g>
  <path d="M22 51V22q0-4 4-4h55q4 0 4 4v8M22 51q0 4 4 4h12"/>
  <path d="m28 45 8-8 3 3m-6-13h6"/>
  <rect class="accent" x="38" y="30" width="65" height="36" rx="5" fill="currentColor" fill-opacity=".08"/>
  <path class="accent" fill="currentColor" d="m66 41 12 7-12 7Z"/>`);
