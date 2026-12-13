# Feedback relay

The desktop app posts a report to `/feedback` on the Worker. Only the Worker can post to the configured Discord channel. It builds the message itself, disables mentions and discards the response body. There is no client-side API key.

## Deployment

Run these commands from the repository root with Node.js LTS. Sign in to the Cloudflare account that owns the Worker. Use a fresh Discord webhook for the feedback channel and revoke any older webhook shipped with a client.

```sh
npx wrangler@4 login --scopes account:read user:read workers_scripts:write
npx wrangler@4 deploy --config feedback/wrangler.jsonc
npx wrangler@4 secret put feedbackWebhook --config feedback/wrangler.jsonc
```

Paste the webhook only at the secret prompt. The Worker returns HTTP 503 until configured. Keep `src/feedback-url.json` set to the deployed HTTPS address ending in `/feedback`. The client accepts only the `gtt-feedback` Worker on a `workers.dev` subdomain. Never add a webhook or Cloudflare token to the client or the repository.

For code updates, run the deploy command again. To rotate the webhook, update the secret and revoke the old webhook in Discord. Existing clients using the same Worker address need no update.

## Limits and testing

The request contains one line of JSON with a random installation ID, kind, message and optional client details. A newline can separate the JSON from one JPEG up to 4 MiB. The relay rejects invalid sizes, checks the image markers, and forwards only the supported fields. It does not authenticate players.

The edge limit is six attempts per minute per network address at each location. A SQLite Durable Object coordinates limits across locations. It allows one report per minute and 20 per UTC day for each network address and installation, plus one every two seconds and 500 per UTC day across the channel. IPv6 addresses share a limit within a /64. Accepted attempts count even if Discord is down. Inactive records expire during daily cleanup.

Run `node --test tests/unit/feedback.test.js tests/unit/feedback-relay.test.js` to check the client and relay against a simulated Discord destination. Use `npx wrangler@4 deploy --config feedback/wrangler.jsonc --dry-run` to validate the Worker without publishing. For a live check without posting to Discord, a POST of an empty JSON object as `application/octet-stream` should return 400 once the secret is configured.
