# Blomp Pocket

A small installable web app for browsing and uploading files to an existing Blomp account. This is an independent project, not an official Blomp app. Sign in with your Blomp credentials; Cloudflare runs the code that relays requests to Blomp.

## Cloudflare Workers deployment

This project uses Workers with Static Assets, not a static-only Pages deployment. It requires a Cloudflare account with Workers enabled. In Cloudflare Workers & Pages, create a Worker connected to this GitHub repository. Use the worker name `blomp-pocket` to match `wrangler.jsonc`, set the deploy command to `npx wrangler deploy`, and use the repository root. Follow Cloudflare's current dashboard instructions.

Before using the deployed app, add the Worker secret `SESSION_SECRET` with a randomly generated value of at least 32 characters (for example, output of `openssl rand -hex 32`). Set it as a secret in Workers settings; do not commit it to GitHub or disclose it. The app deliberately refuses login until it is configured. Changing the secret invalidates existing sessions. The app stores Blomp tokens in an encrypted, HttpOnly, Secure cookie that expires in at most eight hours, and the password is not saved. Signing out clears the browser cookie; an already copied session cookie cannot be revoked by this app until it expires. To invalidate all cookies, rotate SESSION_SECRET.

Cloudflare receives credentials and file data during relay. Protect your Cloudflare account and deployment; deploy only to a host you trust. The source repository is public and must never contain credentials, tokens, files, or `.env` secrets. The People feature runs face analysis on the device in your browser; it does not send photos to an external AI service. This app does not implement personal sharing or object recognition.

Cloudflare plan request-size limits apply. The current UI deliberately limits uploads to **95 MiB per file**, and cannot upload larger videos. It does not use multipart/resumable uploads. Keep the page open; after an interruption, check Blomp before retrying. Uploads use `If-None-Match: *` to request protection from overwrites. Storage quota can be entered manually when Blomp does not report it. The app is a work in progress, and the actual account integration should be tested using disposable files before relying on it.

## Local Node.js version

Run `node server.js`, then open http://localhost:3000. The local server version retains its independent implementation. The frontend still uses the 95 MiB Cloudflare limit.

## Test

Run `npm test` on Node.js 20 or newer. Tests simulate Blomp requests; they do not connect to a live account or verify the Cloudflare platform.

## Immich

The `immich-setup` directory contains the optional local Immich experiment from the previous version. It is not used in the Cloudflare deployment. It reads a separate local copy of Blomp files and does not sync Immich uploads back to Blomp. See `immich-setup/IMMICH-SETUP.txt` for limitations and instructions.

## People

Photo scanning starts automatically while the app is open, or choose **Scan photos** from People for a manual scan. The automatic option can be disabled in People. Face-api.js and its models are served by the app and run in the browser. The app reads supported photos from Blomp; it does not send them to an external AI provider. Only JPEG, PNG, GIF, WebP and AVIF images up to 20 MiB are scanned. The scan may be slow, consume data and can be stopped and restarted. Detection and grouping may be incorrect; review groups and name them yourself. You can search names with `and` to find photos containing both groups. The index includes facial descriptors, cropped thumbnails, names and paths, and is stored in the browser's IndexedDB, separately for each Blomp account on that browser. It is not synced to other devices and can be cleared using **Clear face index**. Clearing browser storage also removes it. The feature does not identify objects such as bikes.

The Cloudflare build must run `npm run build` before `npx wrangler deploy`. `npm run build` copies the pinned face-api.js package and model files to the static assets directory. For local use, run `npm install` and `npm run build` before `node server.js`. The face-api MIT license is included with the npm package.

## Large ZIP upload

The Upload ZIP button saves the ZIP itself into the current Blomp folder. ZIPs up to 20 GiB are uploaded in 32 MiB pieces and assembled as a Swift static large object. Keep the browser open until completion; the upload cannot resume after closing or refreshing, and incomplete parts may remain in `.blomp-pocket-segments` and count against storage. Do not delete this folder or the parts: completed ZIPs depend on them. Deleting large ZIPs from this app is disabled until safe cleanup is supported. Uploading still requires time and network bandwidth. Background extraction is not yet implemented. Do not remove the original ZIP until you verify the Blomp copy.
