# Self-host Spectator View

Run Studio from your own HTTPS origin and pair it with your own Cloudflare relay. The email and usage-count services are optional.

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
