# Blomp Pocket

A small installable web app for browsing and uploading files to an existing Blomp account. This is an independent project, not an official Blomp app. Sign in with your Blomp credentials; Cloudflare runs the code that relays requests to Blomp.

## Cloudflare Workers deployment

This project uses Workers with Static Assets, not a static-only Pages deployment. It requires a Cloudflare account with Workers enabled. In Cloudflare Workers & Pages, create a Worker connected to this GitHub repository. Use the worker name `blomp-pocket` to match `wrangler.jsonc`, set the deploy command to `npx wrangler deploy`, and use the repository root. Follow Cloudflare's current dashboard instructions.

Before using the deployed app, add the Worker secret `SESSION_SECRET` with a randomly generated value of at least 32 characters (for example, output of `openssl rand -hex 32`). Set it as a secret in Workers settings; do not commit it to GitHub or disclose it. The app deliberately refuses login until it is configured. Changing the secret invalidates existing sessions. The app stores Blomp tokens in an encrypted, HttpOnly, Secure cookie that expires in at most eight hours, and the password is not saved. Signing out clears the browser cookie; an already copied session cookie cannot be revoked by this app until it expires. To invalidate all cookies, rotate SESSION_SECRET.

Cloudflare receives credentials and file data during relay. Protect your Cloudflare account and deployment; deploy only to a host you trust. The source repository is public and must never contain credentials, tokens, files, or `.env` secrets. The People feature runs face analysis on the device in your browser; it does not send photos to an external AI service. This app does not implement personal sharing or object recognition.

Cloudflare plan request-size limits apply. Files over 95 MiB use the chunked upload described below, regardless of file type. While the page stays open, temporary connection failures are retried with backoff. Completed files stay uploaded; the interrupted ordinary file is sent again. Large files resume at the last completed part, and only the interrupted part is resent. On supported browsers, files selected with the app’s file or folder picker can resume after a refresh when access to the original files is already granted. If permission is needed, the queue remains paused until the user presses Start uploads and grants access. The browser stores file handles and upload checkpoints. Interrupted ordinary files are resent, while completed large-file parts are retained while their upload ticket remains valid. Unsupported pickers or blocked browser storage do not provide refresh recovery, and an expired session may prevent resumption. If the app cannot confirm an upload after an interruption, check Blomp before retrying. Uploads use `If-None-Match: *` to request protection from overwrites. Storage quota can be entered manually when Blomp does not report it. The app is a work in progress, and the actual account integration should be tested using disposable files before relying on it.

## Local Node.js version

Run `node server.js`, then open http://localhost:3000. The local server version retains its independent implementation. The frontend still uses the 95 MiB Cloudflare limit.

## Test

Run `npm test` on Node.js 20 or newer. Tests simulate Blomp requests; they do not connect to a live account or verify the Cloudflare platform.

## Immich

The `immich-setup` directory contains the optional local Immich experiment from the previous version. It is not used in the Cloudflare deployment. It reads a separate local copy of Blomp files and does not sync Immich uploads back to Blomp. See `immich-setup/IMMICH-SETUP.txt` for limitations and instructions.

## People

People scans run in the browser while the page is open. Supported JPEG, PNG, GIF, WebP and AVIF photos up to 20 MiB are downloaded from Blomp for face analysis. Face groups, cropped thumbnails, descriptors, names, photo paths, scan signatures and undo history are saved in the user's Blomp account as `.blomp-pocket-data/people-index-v1.json` and a local IndexedDB cache; they are not end-to-end encrypted by this app. Open People on the original device and wait for sync before opening it on a second device. Existing photos do not need rescanning on each device. An unchanged content hash and size are reused even if the modification timestamp changed; new or changed photos are scanned. Conflicting offline changes are kept locally until the user chooses a version; a backup is retained in that browser. Detection and matching can be wrong. Clear face index clears the synced People index, not photos. The app does not scan automatically at sign-in.


The Cloudflare build must run `npm run build` before `npx wrangler deploy`. `npm run build` copies the pinned face-api.js package and model files to the static assets directory. For local use, run `npm install` and `npm run build` before `node server.js`. The face-api MIT license is included with the npm package.

## Large file upload

Files up to 95,000 MiB are uploaded in pieces and assembled as Swift static large objects. Pieces are at least 32 MiB and increase as needed up to 95 MiB, with at most 1,000 parts. Blomp may impose lower account or service limits. Interrupted uploads retry from the last completed part; refresh recovery requires supported browser file handles and an unexpired upload ticket. Incomplete parts may remain in `.blomp-pocket-segments` and count against storage. Do not delete this folder or its parts: completed large files depend on them. Deletion of static large files is temporarily blocked after an incomplete cleanup response was observed. Keep the original until you verify the Blomp copy.

## Photos filters

Photos can be sorted by file modification time, name or size. Search matches named People groups as well as file names; `Mummy and Ankit` shows photos indexed for both. Select a person and choose **Only selected person(s)** to exclude photos tagged with other indexed people. Unrecognized or unscanned faces may still be present, and people matches can be inaccurate. Filtering uses the existing People index and does not run another scan. Results and sort order are finalized as storage pages finish loading.

## Preview and People downloads

Image previews are resized to at most 1280 pixels in the browser and cached in IndexedDB, per account. Supported videos use a cached thumbnail frame; unsupported formats keep their play icon. Visible thumbnails are prioritized from top to bottom, and nearby previews load later. Newly uploaded images can be prepared from the selected file. Existing images need to be downloaded from Blomp once per device and file version before a small preview can be cached. Browser storage may be cleared or unavailable. Download original retrieves the unmodified file from Blomp.

Open a People group and choose **Download photos as ZIP** to download original photo bytes with their folder paths. Browsers supporting the File System Access API stream the archive to a chosen file. Other browsers build it in memory with a 300 MiB limit. Keep the app open while downloading, and check any errors. Groups are based on the local face index and may be inaccurate or outdated.

## Duplicate review

Before each batch is uploaded, the app lists stored files and compares each incoming file against same-size candidates by reading their bytes. Verified identical files are skipped; same-size files with different content are uploaded. If a comparison cannot be completed, that file fails with a reason and can be retried with Upload anyway. The check may take time and download substantial data, especially for large files; it only checks files already stored in Blomp. It does not automatically delete stored files. An explicit duplicate scan remains available. Replacement of matching ordinary files requires explicit confirmation; large-object replacement is unavailable.

Upload speed and time are estimates for the current file, based on bytes sent and elapsed time. Stop cancels the active browser request and stops the rest of the queue, but Blomp may have completed an in-flight request. Folder deletion lists and deletes its contained objects one by one; progress is by object count, not bytes, and stop takes effect between requests. Bulk archive deletion cannot be interrupted once Blomp accepts it. Already deleted files cannot be recovered by the app. Verify the result in Blomp after stopping or any error.


## Importing a Google Drive folder

In My files, choose Upload → Import from Google Drive. Connect the test Google account, browse to a folder, select it, and press Upload in the normal queue. The folder and subfolder paths are preserved; source files stay in Drive. This testing-mode OAuth client currently allows only the configured test account. Other accounts require the appropriate Google verification or test-user configuration.

The browser requests read-only access to the account's Drive files. For direct transfer it sends the Google access token temporarily in an HTTPS request header to the app server; the app does not persist it. Normal Drive files, including large file parts and duplicate comparisons, transfer between Google Drive and Blomp on the server. The device sends control requests rather than transferring photo bytes. Google-native document exports are still prepared in the browser. Keep the page open; refresh recovery is not available for Drive imports, and an expired Google authorization requires reconnecting. Google Docs, Sheets, Slides, Drawings and Apps Script are exported to standard file formats; Google limits direct exports to 10 MB. Other Google-native types, shortcuts, and files that cannot be downloaded are reported individually; empty folders are not preserved. Duplicate names are kept with different destination names. Normal Blomp upload size and storage limits still apply.

## Importing photos

Photos → Import photos adds chosen image files to the existing upload queue; the user must press Upload. Google Photos and Playbook can only be selected if the device exposes them in its file picker; otherwise download the originals and choose those files. Direct account integration is not configured. Direct HTTPS image links may also be added, if the origin permits cross-origin requests and does not redirect. Sharing and album pages are not image files. Browser link imports are limited to 512 MiB per image and do not support refresh recovery; device-selected files follow the usual upload limits. Nothing is sent to Blomp until Upload is pressed.

## Photo and video pages

The app shows a saved media listing immediately when available and updates it in the background. Without a saved listing, results appear as storage pages arrive; ordering becomes complete after all pages are checked. Storage supplies last-modified timestamps, which usually reflect upload time but can change later; they are not a guaranteed original upload date. Photos show 20 at a time and videos show 10. Load more reveals the next batch; the next batch's previews are preloaded in the background when available and pause for uploads. People scans retain their explicit consent, progress and sync-conflict choices in the compact People view.

After sign-in completes, the app gathers the media listing and prepares previews for the newest 20 photos and 10 videos in the background. Opening Photos or Videos reuses an in-progress or recently completed listing; its next batch is prepared after the section opens. Uploads pause this work. The listing is cached per account in this browser’s IndexedDB and is refreshed after five minutes; cached paths and metadata remain on the device until browser storage is cleared or invalidated by an in-app upload or deletion. Logging out clears the in-memory copy. The first background listing may still take time on large libraries; no media preloading is awaited by login.

People search and naming suggest existing saved names; selecting a name already in use retains the existing merge confirmation. In a person's photos, Choose as cover photo stores a small square copy in the synced People index without modifying the source photo. Opening an image preview and clicking it opens a full-screen viewer with zoom, next/previous and an optional looping slideshow. Escape closes the full-screen viewer and leaves the preview open.

## Moving folders

In My files, use a folder’s Move button or drag it onto another folder (drag onto My files to target the root). Folder moves in the Cloudflare app copy every object to an unoccupied destination, verify each copy, update and sync People paths, then conditionally remove the originals. Keep the page open and avoid changes to the same folders on other devices while moving. Temporary space is needed for the copies. The process is not atomic: interrupted or failed moves may leave copies in both places; check the progress message before retrying. Existing destination folders are never merged or overwritten. Folders containing large-object manifests or unsupported encodings are blocked during preflight, before any copying.
