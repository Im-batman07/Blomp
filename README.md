# Blomp Pocket

A small installable web app for browsing and uploading files to an existing Blomp account. This is an independent project, not an official Blomp app. Sign in with your Blomp credentials; Cloudflare runs the code that relays requests to Blomp.

## Cloudflare Workers deployment

This project uses Workers with Static Assets, not a static-only Pages deployment. It requires a Cloudflare account with Workers enabled. In Cloudflare Workers & Pages, create a Worker connected to this GitHub repository. Use the worker name `blomp-pocket` to match `wrangler.jsonc`, set the deploy command to `npx wrangler deploy`, and use the repository root. Follow Cloudflare's current dashboard instructions.

Before using the deployed app, add the Worker secret `SESSION_SECRET` with a randomly generated value of at least 32 characters (for example, output of `openssl rand -hex 32`). Set it as a secret in Workers settings; do not commit it to GitHub or disclose it. The app deliberately refuses login until it is configured. Changing the secret invalidates existing sessions. The app stores Blomp tokens in an encrypted, HttpOnly, Secure cookie that expires in at most eight hours, and the password is not saved. Signing out clears the browser cookie; an already copied session cookie cannot be revoked by this app until it expires. To invalidate all cookies, rotate SESSION_SECRET.

Cloudflare receives credentials and file data during relay. Protect your Cloudflare account and deployment; deploy only to a host you trust. The source repository is public and must never contain credentials, tokens, files, or `.env` secrets. This app does not implement personal sharing or AI recognition.

Cloudflare plan request-size limits apply. The current UI deliberately limits uploads to **95 MiB per file**, and cannot upload larger videos. It does not use multipart/resumable uploads. Keep the page open; after an interruption, check Blomp before retrying. Uploads use `If-None-Match: *` to request protection from overwrites. Storage quota can be entered manually when Blomp does not report it. The app is a work in progress, and the actual account integration should be tested using disposable files before relying on it.

## Local Node.js version

Run `node server.js`, then open http://localhost:3000. The local server version retains its independent implementation. The frontend still uses the 95 MiB Cloudflare limit.

## Test

Run `npm test` on Node.js 20 or newer. Tests simulate Blomp requests; they do not connect to a live account or verify the Cloudflare platform.

## Immich

The `immich-setup` directory contains the optional local Immich experiment from the previous version. It is not used in the Cloudflare deployment. It reads a separate local copy of Blomp files and does not sync Immich uploads back to Blomp. See `immich-setup/IMMICH-SETUP.txt` for limitations and instructions.
