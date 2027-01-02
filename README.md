# OnTime

Tasks, projects, notes, mind maps and habits in one app, with a day, week and month calendar, a board, due dates, email reminders, notifications, search and a calendar link. It runs on Mac, Windows, Android, iPhone and the web, and every device updates within moments of a change.

| Part | Where it lives |
| --- | --- |
| Website, web app and iPhone app | GitHub Pages |
| Mac, Windows and Android apps | Built by GitHub Actions, downloaded from Releases |
| Accounts, sync and reminders | A Cloudflare Worker on your account (fits the free plan for personal use) |

## Set it up

You need [Node 22 or newer](https://nodejs.org), [git](https://git-scm.com) and the [GitHub command line tool](https://cli.github.com).

1. Get two things:
   - **Cloudflare:** in the dashboard, open **Workers & Pages** once so your account gets a `workers.dev` address, and copy the account ID shown there. Then go to **My Profile > API Tokens > Create Token** and use the **Edit Cloudflare Workers** template.
   - **A way to send email.** The simplest is your own Gmail: turn on 2-Step Verification, then create an [app password](https://myaccount.google.com/apppasswords). iCloud, Yahoo and most other mailboxes work the same way. Outlook.com and Hotmail don't allow it. See [Sending email](#sending-email) for other options.
2. In this folder, run:
   ```
   gh auth login
   gh auth refresh -s workflow
   npm install
   npm run setup
   ```
   Don't upload the files yourself: this does it, and the website only takes 100 at a time. If you already made a repository, type its name when asked.

   It creates a public GitHub repository, stores your keys as encrypted GitHub secrets, turns on Pages and starts the first deploy.
3. When **Actions > Deploy site and backend** is green, open `https://YOUR-NAME.github.io/ontime/` and create your account.
4. Go to **Actions > Release apps > Run workflow** and enter `1.0.0`. The website's download buttons find the finished apps by themselves.
5. **Back up the `.keys` folder** in a password manager. Without it, apps you've already installed can't be updated.

The repository has to be public for free GitHub Pages and for the apps to download updates. It contains code only.

## Installing

- **Mac:** open the `.dmg`. The first time, go to System Settings > Privacy & Security > Open Anyway. That warning goes away only with a paid Apple Developer account (see below).
- **Windows:** run the `setup.exe`. On the blue warning, choose More info > Run anyway.
- **Android:** open the `.apk` on your phone and allow the install. Chrome needs to be installed.
- **iPhone and iPad:** open the web app in Safari, then Share > Add to Home Screen. Notifications only work when it's opened from there.

On each device, turn on **Settings > Notifications** and send yourself a test. On Mac and Windows, notifications arrive while OnTime is running, and closing the window keeps it running in the menu bar or tray. Turn on **Open at login** to keep it that way.

## Handy to know

- **Quick add** understands dates at the end of a task: `Send invoice tomorrow 3pm due fri #work !`, or `Write report tomorrow 9am for 1.5h`, or `Workshop friday 9am to 11:30am`, or `Water plants every week`.
- **Shortcuts:** `/` search or run a command, `N` new task, `T` today, `D` `W` `M` day, week and month, `H` home, `B` board, `P` projects, `I` progress, arrow keys to move back and forward.
- **Time blocking:** in the day and week views a task is as tall as the time it takes. Set when it starts and ends in the task, or drag its lower edge. Drag a task to move it, or click an empty time to add one.
- **Details:** a task can hold a location (with a map link), a web link, people, a checklist and notes. They show in reminder emails and in the calendar link too.
- **Home:** what is overdue, today, coming up, your habits, active projects and recent notes, on one screen.
- **Projects:** one page for a project's tasks, notes, maps and links, with a due date and progress. Deleting a project keeps what was in it.
- **Files:** store documents and pictures in a project (up to 25 MB each, 4 GB in all), by choosing them or dropping them on the page. They live in your own Cloudflare account, and only a signed-in device can open them.
- **Notes:** headings, lists, checklists and bold text, templates, and links between notes (type `[[`). Renaming a note updates the links to it.
- **Map:** put ideas on cards, connect them, and explain each connection. Check cards off, attach notes and files to them, turn them into tasks (ticking one ticks the other), and export the map as a picture or a text checklist.
- **Board:** drag cards between To do, Doing and Done. A task with a start time moves to Doing by itself when that time comes, and stays there until you finish it. On a phone, hold a card for a moment first.
- **Colors:** a task uses its list's color unless you pick another one for it.
- **Notes:** plain text that saves as you type. **Make line a task** turns the line you're on into a task and reads any date in it. If two devices edit the same note at the same moment, the last one saved wins.
- **Calendar link:** turn it on in Settings, then add the address to Google, Apple or Outlook calendar. It's one-way, and calendar apps can take hours to show changes. Anyone with the link can see your open tasks. Turn it off to cancel it.

## Changing and updating it

- **Web, iPhone, Android and backend:** push to `main`. They update themselves.
- **Mac and Windows:** run **Release apps** with a higher version. Installed apps download it and offer a restart.
- **Android shell:** only needs a new APK if you change something in `android/`. If you do, raise `ANDROID_SHELL` in `shared/types.ts` so phones offer the download.

To run it on your computer, use `npm run dev:api` in one terminal and `npm run dev` in another, then open `http://localhost:5173/app/`. Sign-in codes are printed in the first terminal. `npm test` runs the tests.

## Settings on GitHub

`npm run setup` fills these in. Change them under **Settings > Secrets and variables > Actions**, then rerun the deploy.

| Name | Type | What it does |
| --- | --- | --- |
| `ALLOWED_EMAILS` | Secret | Who may have an account, separated by commas. `*` lets anyone sign up. |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secret | Deploys the backend |
| `EMAIL_PROVIDER` | Variable | `smtp` (your own mailbox), `brevo`, `resend` or `cloudflare` |
| `SMTP_USER`, `SMTP_PASSWORD` | Secret | Your mailbox address and its app password |
| `SMTP_HOST`, `SMTP_PORT` | Variable | Your mail server, like `smtp.gmail.com` and `465`. Only 465 and 587 work. |
| `BREVO_API_KEY`, `RESEND_API_KEY` | Secret | Only for those services |
| `EMAIL_FROM` | Variable | The sender address |
| `TAURI_*`, `ANDROID_*` | Both | Signing keys from `.keys` |
| `API_URL`, `SITE_URL` | Variable | Only if you use custom domains |
| `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | Secret | Optional. Removes the Mac warning |

### Sending email

Run `npm run setup` again to change how email is sent. Press Enter to keep everything else.

- **Your own mailbox:** reminders come from your own address. An app password can open your mailbox, so it's stored only as an encrypted secret on GitHub and Cloudflare. You can cancel it any time in your account. Google cancels app passwords when you change your Google password, so make a new one and run setup again if that happens.
- **Brevo:** free for 300 emails a day. Verify a sender address there first.
- **Resend:** free. Without your own domain, it only delivers to the address you signed up with.
- **Cloudflare:** needs a domain on Cloudflare. On the free plan it delivers only to addresses you've verified under Email Routing.

## How it's protected

- Your password is stretched on your device (PBKDF2, 600,000 rounds) and never sent. The server keeps only a salted hash of the result.
- New devices need a code sent to your email. Password resets use a longer one. Tries are limited, codes expire after 10 minutes, and you can sign any device out remotely.
- The build steps on GitHub are pinned to exact versions, and Dependabot proposes updates. `npm test` includes a set of attacks on the backend.
- Only addresses in `ALLOWED_EMAILS` can have an account. Each account has its own separate database.
- Everything travels over HTTPS, and push messages are encrypted so only the receiving device can read them.
- Desktop updates are signed with your key, and the apps refuse anything else.
- **Not end-to-end encrypted:** the server has to read task titles to put them in reminder emails, so someone with access to your Cloudflare account could read your tasks.
- All sites under one `github.io` name share browser storage. Don't host pages you don't trust under the same GitHub account, or give this one its own domain.
