# Blomp Pocket

A small installable web app for browsing and uploading files to an existing Blomp account. This is an independent project, not an official Blomp app. Sign in with your Blomp credentials; Cloudflare runs the code that relays requests to Blomp.

## Cloudflare Workers deployment

This project uses Workers with Static Assets, not a static-only Pages deployment. It requires a Cloudflare account with Workers enabled. In Cloudflare Workers & Pages, create a Worker connected to this GitHub repository. Use the worker name `blomp-pocket` to match `wrangler.jsonc`, set the deploy command to `npx wrangler deploy`, and use the repository root. Follow Cloudflare's current dashboard instructions.

Before using the deployed app, add the Worker secret `SESSION_SECRET` with a randomly generated value of at least 32 characters (for example, output of `openssl rand -hex 32`). Set it as a secret in Workers settings; do not commit it to GitHub or disclose it. The app deliberately refuses login until it is configured. Changing the secret invalidates existing sessions. The app stores Blomp tokens in an encrypted, HttpOnly, Secure cookie that expires in at most eight hours, and the password is not saved. Signing out clears the browser cookie; an already copied session cookie cannot be revoked by this app until it expires. To invalidate all cookies, rotate SESSION_SECRET.

Cloudflare receives credentials and file data during relay. Protect your Cloudflare account and deployment; deploy only to a host you trust. The source repository is public and must never contain credentials, tokens, files, or `.env` secrets. The People feature runs face analysis on the device in your browser; it does not send photos to an external AI service. This app does not implement personal sharing or object recognition.

Cloudflare plan request-size limits apply. The current UI limits non-ZIP uploads to **95 MiB per file**; ZIP archives can use the chunked upload described below. While the page stays open, temporary connection failures are retried with backoff. Completed files stay uploaded; the interrupted ordinary file is sent again. Large ZIPs resume at the last completed 32 MiB part, and only the interrupted part is resent. On supported browsers, files selected with the app’s file or folder picker can resume after a refresh when access to the original files is already granted. If permission is needed, the queue remains paused until the user presses Start uploads and grants access. The browser stores file handles and upload checkpoints. Interrupted ordinary files are resent, while completed ZIP parts are retained while their upload ticket remains valid. Unsupported pickers or blocked browser storage do not provide refresh recovery, and an expired session may prevent ZIP resumption. If the app cannot confirm an upload after an interruption, check Blomp before retrying. Uploads use `If-None-Match: *` to request protection from overwrites. Storage quota can be entered manually when Blomp does not report it. The app is a work in progress, and the actual account integration should be tested using disposable files before relying on it.

## Local Node.js version

Run `node server.js`, then open http://localhost:3000. The local server version retains its independent implementation. The frontend still uses the 95 MiB Cloudflare limit.

## Test

Run `npm test` on Node.js 20 or newer. Tests simulate Blomp requests; they do not connect to a live account or verify the Cloudflare platform.

## Immich

The `immich-setup` directory contains the optional local Immich experiment from the previous version. It is not used in the Cloudflare deployment. It reads a separate local copy of Blomp files and does not sync Immich uploads back to Blomp. See `immich-setup/IMMICH-SETUP.txt` for limitations and instructions.

## People

The app asks whether to scan after sign-in and after uploads, or you can choose **Scan photos** from People. Scanning runs while the app is open. Face-api.js and its models are served by the app and run in the browser. The app reads supported photos from Blomp; it does not send them to an external AI provider. Only JPEG, PNG, GIF, WebP and AVIF images up to 20 MiB are scanned. The scan may be slow, consume data and can be stopped and restarted. Detection and grouping may be incorrect; review groups and name them yourself. You can search names with `and` to find photos containing both groups. The index includes facial descriptors, cropped thumbnails, names and paths, and is stored in the browser's IndexedDB, separately for each Blomp account on that browser. It is not synced to other devices and can be cleared using **Clear face index**. Clearing browser storage also removes it. The feature does not identify objects such as bikes.

The Cloudflare build must run `npm run build` before `npx wrangler deploy`. `npm run build` copies the pinned face-api.js package and model files to the static assets directory. For local use, run `npm install` and `npm run build` before `node server.js`. The face-api MIT license is included with the npm package.

## Large ZIP upload

The upload picker saves a selected ZIP itself into the current Blomp folder. ZIPs up to 20 GiB are uploaded in 32 MiB pieces and assembled as a Swift static large object. Keep the browser open until completion; interrupted uploads retry from the last completed part, but cannot resume after closing or refreshing, and incomplete parts may remain in `.blomp-pocket-segments` and count against storage. Do not delete this folder or the parts: completed ZIPs depend on them. Deletion of static large ZIPs is temporarily blocked after an incomplete cleanup response was observed. Never delete the segments of an archive you wish to keep. Uploading still requires time and network bandwidth. Background extraction is not yet implemented. Do not remove the original ZIP until you verify the Blomp copy.

## Preview and People downloads

Image previews are resized to at most 1280 pixels in the browser and cached in IndexedDB, per account. Newly uploaded images can be prepared from the selected file. Existing images need to be downloaded from Blomp once per device and file version before a small preview can be cached. Browser storage may be cleared or unavailable. Download original retrieves the unmodified file from Blomp.

Open a People group and choose **Download photos as ZIP** to download original photo bytes with their folder paths. Browsers supporting the File System Access API stream the archive to a chosen file. Other browsers build it in memory with a 300 MiB limit. Keep the app open while downloading, and check any errors. Groups are based on the local face index and may be inaccurate or outdated.

## Duplicate review

Before upload, the app pages through the main Blomp container and compares filenames across folders. It also compares SHA-256 content for same-size candidates up to 16 MiB each, with at most 30 existing files downloaded per batch. Larger files, ZIP contents, files beyond that limit, and failed comparisons are not verified by content. Name and size alone indicate only a possible match. The review offers skip and renamed copies, and offers explicit replacement of an existing ordinary file for uploads up to 95 MiB when a valid ETag is available. Large-object archives cannot be replaced through the app. Replacement checks the ETag with HEAD and sends If-Match, but Blomp's behavior has not been verified with a real account; keep independent backups and test using disposable files. New uploads still check for an existing destination at upload time. Listing and comparison require the app to stay open.

Upload speed and time are estimates for the current file, based on bytes sent and elapsed time. Stop cancels the active browser request and stops the rest of the queue, but Blomp may have completed an in-flight request. Folder deletion lists and deletes its contained objects one by one; progress is by object count, not bytes, and stop takes effect between requests. Bulk archive deletion cannot be interrupted once Blomp accepts it. Already deleted files cannot be recovered by the app. Verify the result in Blomp after stopping or any error.

