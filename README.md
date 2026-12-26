# OpenEmuLingo

OpenEmuLingo is a Free and Open Source alternative to Emulingo: a browser-based Game Boy Advance
emulator that translates what's on screen with a **local** vision model, so you can play games in
other languages and learn them while you do.

Press **Space** and the current frame is sent to a vision model running on your own machine
(Gemma 4 E4B through Ollama by default). You get the original text and its translation side by side.
No accounts, no subscriptions, no cloud required.

**Live page:** <https://darkxex.github.io/OpenEmuLingo/> (the AI part still runs on your computer, see [GitHub Pages](#alternative-host-the-page-on-github-pages)).

## Features

- GBA emulation in the browser ([gbajs](https://github.com/endrift/gbajs)) with sound
- Manual, on-demand screen translation; the original text can be read aloud
- Translation history with a pager; delete one dialog or all of them with **Delete all**
- Tap a word for its meaning, reading, dictionary form and two short examples with pinyin or kana
- Vocabulary list with rich Anki sentence-mining export: downloadable `.zip` bundle (`deck.tsv` + game screenshots + cached TTS audio), plain `.tsv`, and optional on-demand AnkiConnect push
- Manual save states, `.sav` import/export, `Ctrl+S` / `Ctrl+L`
- Game speed ½×–3×, hold `Alt` for 2× turbo
- Light/dark themes, adjustable text size, English and Spanish interface
- A help dialog explains how to start Ollama, download the model or run the server when something can't be reached
- Responsive layout for small screens (icon buttons) and on-screen touch controls (D-pad with diagonals, A/B, L/R, Start/Select, 2× turbo). They appear on touch devices until a controller connects. You can override this in the menu
- Can be hosted on GitHub Pages, using your local server for the AI (see [below](#alternative-host-the-page-on-github-pages))
- **AYN Thor ready**: built-in controls through the Gamepad API (Nintendo/Xbox layouts, analog stick, L2/R2 analog axis trigger fallback, configurable hotkeys for Translate and Replay voice), 120 Hz-safe GBA frame pacing (`59.73 fps`), Android multi-resume handling, and a **dual-screen companion panel** (`/panel`) for the bottom screen synced live over SSE
- **Textbox crop (ROI) & SHA-256 translation cache**. Full Screen is the default. You can prioritize the top or bottom dialogue box or select a custom crop
- **Full backup & restore (`.json`)**: single-file origin migration for vocabulary, dialogue history, non-secret settings, and GBA saves/save states (Merge or Replace mode; API keys are never exported)
- **Gemini API** as a first-class option next to Ollama: translation (`gemini-3.5-flash-lite` / `3.6` / `3.8`), natural **Gemini TTS voice** (`/api/tts`, WAV/PCM + bounded persistent disk cache, Web Speech fallback) and a quick **tutor Q&A** about the current dialogue
- **Chinese (Simplified / Traditional)** as source and target languages: word segmentation, Pinyin with tone marks, tone colors and an optional Zhuyin view; furigana/romaji for Japanese

## Screenshots

These screenshots use original mock scenes, dialogue and model answers.

**Translate the screen** (press `Space`): original text, readings and translation. **Note** opens a short grammar note.

![Translating a dialog](docs/translate.png)

**Tap a word** for its reading, meaning and an example. **More** shows the rest.

![Word details](docs/word-detail.png)

**Menu**: languages, what to show, voice, speed, text size, save states and the second screen. All else is in **More**.

![Menu](docs/menu.png)

## Start with Docker and Gemini

You need [Docker](https://docs.docker.com/get-started/get-docker/) and a
[Gemini API key](https://aistudio.google.com/apikey). You do not need Node.js or Ollama.

1. [Get the project](#3-get-the-project). In its folder, run `cp .env.example .env`.
2. Open `.env` and paste your key after `GEMINI_API_KEY=`.
3. Run `docker compose up -d`.
4. On the AYN Thor or phone, use the same Wi-Fi and open `http://<computer-ip>:3000`.
   On macOS, `ipconfig getifaddr en0` shows the computer's IP address.

| Task | Command |
| --- | --- |
| Update | `git pull && docker compose up -d --build` |
| Apply a change in `.env` | `docker compose up -d` |
| Read the log | `docker compose logs` |
| Stop | `docker compose down` |

- **Data:** the Docker volume keeps the voice audio. Game saves, saved words and settings are in the browser of
  each device. Use **Menu → More → Backup** to copy them.
- **Key:** `.env` is not in git, the image or the server log. `docker inspect` and `docker compose config` do
  show the key, so do not share their output.
- **Access:** the server has no password. Anyone on your network can use it, and your key pays for it.
- **Other settings:** add any variable from [Configuration](#configuration) to `.env`, except `PORT`, `HOST`,
  `TTS_CACHE_DIR` and the `HTTPS_` variables. To use another port, change the first `3000` in `compose.yaml`.

**If the controller does not work**, the browser may need HTTPS. Install [Tailscale](https://tailscale.com/download)
on the computer and the Thor, and sign in to the same account on both. On the computer, run
`tailscale serve --bg 3000` and follow the link if it asks you to turn on HTTPS. Open the `https://` address it
prints. Browser data does not move to a new address, so make a backup first.

## Requirements

For use without Docker:

- [Node.js](https://nodejs.org) 18 or newer (no `npm install` needed, there are no dependencies)
- [Ollama](https://ollama.com)
- About 10 GB of free RAM/VRAM for the default model (`gemma4:e4b`)
- A modern browser (Chrome, Edge or Firefox)
- A GBA ROM (`.gba`) that you legally own. ROMs are **not** included. If you don't have one, try a free
  homebrew game such as [Skyland](https://github.com/evanbowman/skyland) or browse
  [gbadev-org/games](https://github.com/gbadev-org/games).

## 1. Install Ollama

**Windows**: download the installer from <https://ollama.com/download> and run it.
Or with winget:

```powershell
winget install Ollama.Ollama
```

**macOS**: download from <https://ollama.com/download>, or `brew install ollama`.

**Linux**:

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

Check that it works:

```bash
ollama --version
```

Ollama runs a local server at `http://localhost:11434`. On Windows and macOS the app starts it
automatically. On Linux, or if it isn't running, start it with:

```bash
ollama serve
```

## 2. Download the vision model

```bash
ollama pull gemma4:e4b
```

This downloads a few GB the first time. If you are short on memory, use the smaller model
(see [Configuration](#configuration)):

```bash
ollama pull gemma4:e2b
```

## 3. Get the project

```bash
git clone https://github.com/darkxex/OpenEmuLingo.git
cd OpenEmuLingo
```

## 4. Run it

```bash
node server.js
```

Open <http://localhost:3000>.

1. Click **Load a game** on the empty screen and pick your `.gba` file.
2. Play. When text appears on screen, press **Space** (or the **Translate** button).
3. The first translation is slower because Ollama has to load the model; the next ones are faster.

To use another port: `PORT=8080 node server.js` (PowerShell: `$env:PORT=8080; node server.js`).

## Alternative: host the page on GitHub Pages

The emulator, save states and UI are static files, so they can be hosted on GitHub Pages. The AI
part still runs on **your** machine: the hosted page calls a local `node server.js`, which talks to
your local Ollama.

1. Start Ollama. Then start the server and allow the hosted page:
   `ALLOWED_ORIGINS=https://darkxex.github.io node server.js`
   (PowerShell: `$env:ALLOWED_ORIGINS="https://darkxex.github.io"; node server.js`).
2. Open the hosted page: <https://darkxex.github.io/OpenEmuLingo/>
3. Load a ROM and translate as usual. The page sends requests to `http://localhost:3000`.

Notes:

- Pages can only serve static files, so without `node server.js` running locally the page loads and
  plays games but can't translate (it shows "Can't reach the translation server").
- By default the server accepts only its own pages: `localhost`, IP addresses and local network names.
  Other websites, including the hosted page, need `ALLOWED_ORIGINS` (comma separated). Use it for your
  own domain name too, for example behind a reverse proxy.
- To point the page at a different server or port, open it once with `?api=`, for example
  `...?api=http://localhost:8080`. It is remembered in your browser; `?api=` (empty) resets it. An
  address on another computer needs your confirmation.
- Browsers: Chrome and Edge may ask for permission to access devices on your local network, so
  click Allow. Firefox works. Safari blocks `https` pages from calling `http://localhost`, so use
  the local page there.
- To publish your own copy: fork the repo, then in **Settings → Pages** set **Source** to
  **GitHub Actions**. The workflow in `.github/workflows/pages.yml` deploys the `public/` folder on
  every push to `main`.

## Use it from your phone

The AI runs on your computer, so the phone talks to the server on your PC over your local network:

1. On your computer, start Ollama and `node server.js` (steps 1–4 above).
2. Connect the phone to the **same Wi-Fi** network.
3. Find your computer's local IP address (`ipconfig` on Windows, `ifconfig` or `ip a` on macOS/Linux),
   for example `192.168.1.20`.
4. On the phone, open `http://192.168.1.20:3000`.
5. Load a `.gba` ROM from the phone and play with the on-screen controls. Tap **Translate** to translate.

Notes:

- If Windows asks about the firewall the first time Node starts, allow it on **private** networks.
- Use the `http://` address from step 4, not the GitHub Pages one: an `https` page can't call an `http://`
  server on your network, so the hosted page can play games on a phone but can't translate.
- The server has no password. Only use this on a network you trust, and stop it when you're done. Anyone on the
  network can use the API and change settings (they can't read a Gemini key back, but they can use it).

## AYN Thor: dual screen + gamepad

The AYN Thor has two screens and built-in controls. You can play on either screen and use the other
for translations and vocabulary. The game fits the available height as the controls change.

1. The shortest way is [Docker and Gemini](#start-with-docker-and-gemini). Without Docker, on a computer on the same trusted Wi-Fi, start Ollama with the vision model installed (steps 1–2).
   Run `node server.js` from the project directory and find the LAN address in the console.
2. On the Thor, open that address in Chrome on the screen you want for play. Load your own `.gba`
   file from the device. Set **From** to the language on screen and **To** to your preferred translation.
   Both are also at the top of **Menu**.
3. On the other screen, open the URL in **Menu → Second screen**. You can also append `/panel`
   to the server address and enter the six-character pairing code. Keep both windows open.
4. Press a controller button and check **Menu → More → Gamepad**. If the controller is missing, see
   [LAN HTTPS setup](#lan-https-setup-ayn-thor). Tap **Translate** on either screen or press **L2**.
   Press **R2** to hear the original line again.

### Choose reading aids

**Show** in the menu and in the panel settings has three choices. **Translation** gives the original line and its
translation. **Readings** adds pinyin, kana or romaji. **Original first** hides the translation until you ask for it.
For the kind of reading, use **Menu → More → Readings** on the game screen and **More** in the panel
settings. Each screen keeps its own reading preferences. In the panel settings, choose
**Text size → Normal, Large or Extra large**. The panel remembers the size after a reload.
Word meanings are hidden until you tap a word. **Word meanings** in **More** shows them all.

| Game text | From | Reading aid |
| --- | --- | --- |
| Simplified Chinese | Chinese (Simplified) | Start with Pinyin and tone colors. |
| Traditional Chinese | Chinese (Traditional) | Choose Zhuyin for Bopomofo or Pinyin for Latin letters. |
| Japanese | Japanese | Furigana adds kana to kanji. Choose Romaji for Latin readings, including kana-only lines. |

Start with **Capture area → Full**, especially for menus. If the script is ambiguous, set **From** explicitly.
A game’s file name or region code can differ from its dialogue language.

### Both Thor layouts

These browser screenshots simulate **scale 2** with original mock scenes, dialogue and model answers.
The viewports are 960 × 540 and 620 × 540 CSS pixels. The actual display scale on a physical Thor
has not been verified. Open an image to see it at full resolution.

| 1920 × 1080 | 1240 × 1080 |
| --- | --- |
| ![Chinese game screen with a lighthouse](docs/thor-game-1920.png) | ![Chinese panel with tone-colored Pinyin and a saved word](docs/thor-panel-1240.png) |
| ![Japanese panel with furigana and a word lookup](docs/thor-panel-1920.png) | ![Japanese game screen with a moonlit lake](docs/thor-game-1240.png) |

When the panel is connected, the buttons below the game leave after a few seconds and the game uses the
whole height. Tap the game, or open and close the menu, to bring them back.

In **Automatic** mode, the side panel hides when `/panel` connects, and the touch pad hides when Chrome detects a
controller. Press the side panel button to override the first, or **Menu → More → Touch controls** for the second.
**Menu → Second screen → Side panel** also has **Automatic**, **Show** and **Hide**. Touch controls return to
automatic when your choice matches what the app would do. Older settings and
backups migrate saved visible defaults to **Automatic** and retain hidden controls. New choices persist.

The panel puts the original above the translation, with readings above the words. Tone colors are on the
Pinyin or Zhuyin only. **Translate** and the voice button stay at the top as you scroll.
A dot next to them appears only when the game screen is not connected.
Tap a word for its reading, meaning and **Save** in one row, with one example below. **More** shows the
others. The word card sits below the translation and never covers it. **History**, **Words** and **Tutor** are closed until you tap them. Anki export is in **Words**. Sync uses
Server-Sent Events (`: ping` keepalive heartbeats, boot-scoped `Last-Event-ID`, and lightweight status updates) plus
small HTTP calls, with no npm dependencies. The pairing code stays the same across server restarts, so you can bookmark
the panel URL. Ten wrong codes in a minute block pairing for that address until the minute ends.

**Android Chrome & 120 Hz tips:**

- The emulator uses a time-accumulated frame pacer (`59.73 fps`) so games run at normal speed even on 120 Hz screens.
- In Android multi-window / multi-resume mode, tapping `/panel` does **not** pause the GBA on the
  game screen (a subtle focus hint appears until you tap the game again). On visibility/resume/online transitions,
  both tabs automatically resync via `GET /api/session/:code` + `Last-Event-ID`.

### Reading while you play

- **Wait for text** is on by default. The full area watches for new pixels in horizontal
  bands across the frame. Top, Bottom and Custom watch their selected area. The app samples every
  50 ms and captures after 250 ms of quiet. Printing that advances along a row can extend the
  900 ms deadline up to 2.5 seconds. Press Translate again for an immediate capture or turn off
  the wait in **Menu → More**.
- **Use previous lines** is off by default. Enabling it sends the current provider up to three
  prior original dialogue lines with speaker names when available. Each line allows 96 Unicode
  characters including up to 24 for the name. The context resets on a game change, restart,
  save/state load, language change, history clear or reload. Removing one line discards context
  through that line and preserves later, unrelated joins. Saved history never seeds a new
  conversation. A language change or single deletion lets an active request finish in its original
  language pair.
- When context is on, a confirmed continuation can span two or three pages. The app checks
  the speaker and sentence boundaries and requires a single translation of the full sentence
  in the same model response. Uncertain pages stay separate. **This page only** preserves the
  current page, including any later sentences. Saved words use the joined example and their
  own page’s screenshot when available. After correcting an earlier fragment, check the last
  page again to refresh the whole translation.
- **Original first** is a choice of **Show** in **Menu** and the panel settings. Tap to show readings.
  Tap a word to look it up while the sentence translation stays hidden. Tap **Show meaning**
  to reveal the sentence. Kana-only Japanese still has a word lookup step, even with furigana
  selected. Only lines without tappable words or languages without readings skip that step.
  Both screens share the reveal stage. Auto voice waits for
  the first reveal. The standard view still shows everything immediately.
  Press **R3** to reveal with a controller.

### What the learner sees

- A wrong reading is worse than none. Chinese pinyin must have one syllable for each character. Kana and romaji must
  say the same. If an answer is about another word or reading, the card shows only what the line itself says.
- Japanese lines are split at every particle. A particle shows its job, such as "marks topic". A verb keeps its
  endings, and its card shows the dictionary form.
- Pinyin uses dictionary tones: 不要 is always bù yào. 儿 is a final r only where it is spoken so (哪儿 nǎr, 女儿 nǚ ér).
  A reading that does not match its characters is left out.
- A line has at most one note of 15 words.
- The language model writes the readings, meanings and notes. The app checks their form, not every fact.

### Measured overhead and known limits

- In desktop Chrome with four games and a mock provider, the time from Translate to capture
  was **308–675 ms** on settled dialogue (median **310 ms**, 12 samples) and **906–1,337 ms**
  while text was printing (four samples). With waiting off, all four measured under 1 ms.
  These times exclude inference. Animations can delay capture, and long pauses between
  letters, scrolling text or printing beyond the cap can still leave an incomplete line.
- Empty or disabled context adds **zero** prompt bytes. One three-character Chinese line
  added **368 UTF-8 bytes** (362 characters). Three full lines with speaker names, each using
  96 three-byte characters in total, added **1,295 bytes** (719 characters including instructions
  and JSON). Actual size depends on the characters and escaping.
- Small fonts, names, word boundaries and readings can be misread. The [accuracy report](docs/accuracy/)
  describes the earlier sample. Browser tests with mock answers verify UI behavior. They cannot
  establish live recognition accuracy or physical Thor performance.

Optional: you can install an [offline dictionary check](docs/dictionary-check.md#install-and-update). A word gets `≠` only when the dictionary disagrees with the reading. For Japanese, it also finds the dictionary form.

### Captures and second checks

**Menu → More → Capture area** defaults to **Full**. **Bottom** and **Top** tell the model
where to focus and send the entire frame so it can also read choices, yes/no menus and status panels. **Custom**
sends just the selected area first. If it contains no readable text, the app sends the full frame once. An empty
full frame offers **Try again** and **Use check model**.

**Check again** keeps the current translation visible while a stronger, slower model checks the same capture. It only runs
when you tap it. Choose the check model for your current provider under **Menu → More → AI & voice**. For Ollama,
install the chosen model locally first. Checks leave the normal model unchanged. The server caches successful
translations by image, settings and model. The game tab keeps frames for rechecking in memory until you reload
or remove the entry. You can translate another line while a check runs. The check updates its original
history entry in place. If it fails, **Try again** repeats the check on that frame. Repeated captures
of the same line in the same game and language pair keep the checked translation when available.

**Gamepad** (Menu → More → Gamepad): any controller with the standard browser mapping works (AYN Thor, Xbox, PlayStation,
8BitDo...), including Android controllers that expose L2/R2 triggers on analog axes (`0..1` or resting at `-1`) instead
of digital buttons. Press a button once so the browser detects it.

| Gamepad | GBA / action |
| --- | --- |
| D-pad or left stick | D-pad |
| A / B | A / B (Nintendo layout: A right, B bottom, the AYN Thor default; the Xbox layout swaps them) |
| L1 / R1 | L / R |
| Start / Select | Start / Select |
| L2 (configurable) | Capture + translate |
| R2 (configurable) | Replay voice |
| L3 | Open or close the menu |
| R3 | Next step of the line, then its words |

In the menu and in the words, the D-pad moves, **A** presses and **B** goes back. The game waits. The words open on
the second screen when it is connected. If L2, R2, L3 or R3 has another job, the app takes a free button:
**Menu → More → Gamepad** shows which one.

### LAN HTTPS setup (AYN Thor)

Plain `http://192.168.x.x:3000` works on your LAN (UUID generation and copy-to-clipboard degrade gracefully), but
browsers treat non-localhost `http://` as an **insecure context**, which restricts full Gamepad API access, Wake Lock,
Service Workers, and PWA install. Pick one of these three setups on an AYN Thor:

1. **Tailscale Serve (recommended):** Run `tailscale serve --bg 3000` on your host computer, then open
   `https://<machine>.<tailnet>.ts.net` on the Thor. Tailscale provisions a trusted Let's Encrypt certificate
   automatically (unlocking PWA install, Wake Lock, and Gamepad API) and works away from home too.
2. **Offline LAN HTTPS (`mkcert` + `HTTPS_KEY` / `HTTPS_CERT`):**
   - Generate a local CA and cert for your PC's LAN IP with [mkcert](https://github.com/FiloSottile/mkcert):
     ```bash
     mkcert -install
     mkcert 192.168.1.20 localhost 127.0.0.1
     ```
   - Copy `rootCA.pem` (from `mkcert -CAROOT`) to the AYN Thor and install it in Android **Settings → Security →
     Encryption & credentials → Install a certificate → CA certificate** so Chrome trusts the cert and allows Service
     Workers / PWA install.
   - Start OpenEmuLingo with HTTPS enabled (never commit certificates or private keys):
     ```bash
     HTTPS_KEY=./192.168.1.20+2-key.pem HTTPS_CERT=./192.168.1.20+2.pem node server.js
     ```
     `/api/network-info` and the startup log automatically switch to `https://` URLs.
3. **Quick LAN testing (no cert setup):**
   - In Chrome on the Thor, open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add
     `http://192.168.1.20:3000`, enable it, and relaunch Chrome; **or**
   - Connect via USB and run `adb reverse tcp:3000 tcp:3000`, then open `http://localhost:3000` on the Thor
     (`localhost` is always a secure context).

> **Storage note:** Browser storage (`localStorage` and `IndexedDB` — save states, preferences, and saved vocabulary)
> is isolated per origin, so data does **not** carry over automatically when switching from `http://` to `https://`.
> Use **Menu → More → Backup** (see [Backup & Restore (Origin Migration)](#backup--restore-origin-migration)) to
> export a single `.json` bundle before switching origins.

## Backup & Restore (Origin Migration)

Because browsers isolate `localStorage` and `IndexedDB` per origin, switching from `http://<lan-ip>:3000` to
`https://<lan-ip>:3443` (or Tailscale HTTPS) on an AYN Thor starts with empty storage. Use **Menu → More → Backup**
to move everything in one file:

1. On the old origin (`http://...`), open **Menu → More → Backup** and click **Export** to download
   `openemulingo-backup.json`.
2. On the new origin (`https://...`), open **Menu → More → Backup**, pick **Merge** or **Replace**, and click
   **Import**.
   - The complete file is checked first. An empty save, a damaged state or an impossible date stops the import, and
     nothing changes. The import itself is one step: all of it is stored, or nothing.
   - **Merge** (default) keeps your cards and history and adds what is missing. The newer of two saves stays.
     With the same date, or without one, the app asks. No answer keeps the save on this device.
   - **Replace** deletes what is on this device. It asks before that and offers an export. If the export fails,
     it stops.
3. The app shows the imported words, lines and settings at once, also on `/panel`. The pairing code stays the one
   of this device.

What is included:

- **Vocabulary cards** (all saved cards, metadata, and stored thumbnails)
- **Dialogue history** entries
- **Settings** (languages, theme, speed, reading aids, gamepad hotkeys, textbox ROI crop, AnkiConnect URL/deck/model,
  and non-secret provider/model/voice selections)
- **Game saves and save states**, with the version of the game they belong to

Files of older releases can be imported. Their saves often do not say which version of a game they are for. They
replace nothing: the app asks when you load that game.

**API keys and secrets are never exported:** Gemini API keys (`gbat-gemini-key` / `GEMINI_API_KEY`) and any secret/token
fields are strictly excluded by allowlist/denylist filtering. Re-enter your Gemini key on the new origin if needed.

## Gemini API (optional)

Ollama is still the default and keeps working the same way. To use Google's Gemini API instead:

- Get a key at <https://aistudio.google.com/apikey>, then either start the server with
  `PROVIDER=gemini GEMINI_API_KEY=your_key node server.js`, or paste the key in **Menu → More → AI & voice** and pick
  **Gemini API**. A key entered in the UI stays in the server's memory: it is never returned by the API, never logged,
  and only kept in the browser if you tick *Remember on this device*. Never commit keys.
- Models: `gemini-3.5-flash-lite` (default), `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-helium`, or any custom model id.
- **Voice**: with a key, read-aloud uses Gemini native audio TTS (`gemini-3.8-flash-lite-tts` by default, or `gemini-3.8-flash-tts`, voice selectable, cached in memory and on disk in `TTS_CACHE_DIR` across restarts; handles both `RIFF` WAV and raw PCM responses). Without a key, or if it fails, the browser voice is used. After a billing warning, Auto voice uses the browser for the rest of the page session. Manual replay can still retry the selected engine. Choose the engine in Menu → More → AI & voice.
- **Tutor**: the **Tutor** box (main page and panel) answers grammar or vocabulary questions in at most three sentences about the
  current dialogue. It uses Gemini when a key is set and Ollama otherwise.
- *Note:* Live Gemini API calls are not tested automatically without a `GEMINI_API_KEY`; automated tests cover request shapes, WAV/PCM TTS handling, and error paths using local mocks.

## Controls

| Key | GBA button |
| --- | --- |
| Arrow keys | D-pad |
| `Z` | A |
| `X` | B |
| `A` | L |
| `S` | R |
| `Enter` | Start |
| `Backspace` | Select |
| `Alt` (hold) | 2× speed |
| `Space` | Translate |
| `Ctrl+S` / `Ctrl+L` | Save / load state |
| `Esc` | Open or close the menu, close a help dialog |

## Saves

- Game saves, save states, words and lines are in one browser database (IndexedDB). Each change is stored
  completely or not at all, also when the tab closes.
- **Save states** (`Ctrl+S` / `Ctrl+L`): one for each game. Nothing is saved or loaded automatically: a game always
  starts from the beginning until you press *Load*.
- **In-game saves** (`.sav`): load one from the Menu → More → *Load .sav* (this resets the game, as on real
  hardware) and download it with *Download .sav*. Loading asks first when the game already has a save.
- Each version of a game has its own save, also when two versions share a cartridge code (for example an
  original and a translated copy). The first time you load another version, you can copy the save to it.
- Saves from older releases are copied and stay in their old place too. If one does not say its version, the app
  asks one time when you load the game.
- Only one tab can run the game. A second one shows **Open in another tab**. With **Use here** the first tab saves
  and stops. `/panel` is not affected.
- If the browser has no space, the last good save stays and the app offers the new one as a `.sav` file.
- **Undo** appears after you overwrite a save state, delete a line or remove a word.

## Rich Anki export & AnkiConnect

**Save** in a lookup card keeps the captured sentence, its available reading and translation, the matching
thumbnail and a reference to the sentence audio. Tap the speaker beside the saved sentence to hear it with the selected
voice and cache it when using server TTS. Generated examples stay in the lookup. Words with different
readings or meanings have separate cards, such as 开 "open" and 开 "drive". Older cards and version 1 backups still work.

OpenEmuLingo supports three ways to move saved vocabulary into Anki from both `/` and `/panel`:

1. **Export for Anki (`.zip`), recommended:**
   - Downloads `openemulingo-anki.zip` containing `deck.tsv` plus any captured game screenshots (`.jpg`/`.png`) and
     already-cached TTS audio files (`.wav`). Exports only read cached audio (`cacheOnly: true`) and never trigger bulk
     TTS API calls.
   - To import into Anki desktop:
     1. Unzip `openemulingo-anki.zip`.
     2. Copy all media files (`.jpg`, `.png`, `.wav`) into your Anki profile's `collection.media` folder
        (e.g. `~/Library/Application Support/Anki2/<Profile>/collection.media` on macOS,
        `%APPDATA%\Anki2\<Profile>\collection.media` on Windows, or
        `~/.local/share/Anki2/<Profile>/collection.media` on Linux).
     3. In Anki, open **File → Import…**, choose `deck.tsv`, verify the field mapping, and import.
2. **Text only (`vocabulary-anki.tsv`):**
   - Downloads an 8-column UTF-8 TSV file with Anki import headers (`#separator:tab`, `#html:true`,
     `#columns:Expression Reading Meaning Sentence Translation Notes Image Audio`). Import it in Anki via
     **File → Import…** (media columns stay empty for text-only TSV).
3. **AnkiConnect (optional, on-demand only):**
   - Never called automatically — only runs when you click **Send to Anki** in **Words**.
   - Verifies the target note type (`modelNames`) and ensures the target deck exists (`createDeck`) before uploading
     media (`storeMediaFile`) and notes (`addNote`), preventing orphaned media files and reporting added, duplicate,
     and failed counts (with error details).
   - *(Note: OpenEmuLingo exports `.zip`, `.tsv`, and optional AnkiConnect rather than binary `.apkg` SQLite databases
     in order to maintain zero runtime npm dependencies.)*
   - **Desktop browser on the same PC:** use the default `http://127.0.0.1:8765` and add your OpenEmuLingo origin
     (e.g. `http://localhost:3000`) to AnkiConnect's `webCorsOriginList`.
   - **AYN Thor / phone on LAN:** in AnkiConnect's add-on config on your PC, set `"webBindAddress": "0.0.0.0"` and add
     the OpenEmuLingo origin (e.g. `http://192.168.1.20:3000` or your `https://` origin) to `"webCorsOriginList"`, then
     set the AnkiConnect URL in OpenEmuLingo to `http://<PC-LAN-IP>:8765` (note: an `https://` page may block mixed
     `http://` requests, in which case use **Export for Anki**).

## Configuration

Environment variables, all optional:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Web server port |
| `HOST` | `0.0.0.0` | Address to listen on (`127.0.0.1` = this computer only, no LAN/second screen) |
| `HTTPS_KEY` | – | Optional path to a PEM private key file (requires `HTTPS_CERT`; switches server to HTTPS) |
| `HTTPS_CERT` | – | Optional path to a PEM certificate file (requires `HTTPS_KEY`) |
| `PROVIDER` | `ollama` | `ollama` or `gemini` (can also be changed in Menu → More → AI & voice) |
| `OLLAMA_URL` | `http://localhost:11434` | Ollama address |
| `OLLAMA_MODEL` | `gemma4:e4b` | Vision model to use, e.g. `gemma4:e2b` for less memory |
| `OLLAMA_CHECK_MODEL` | `gemma4:26b` | Local model for manual checks |
| `GEMINI_API_KEY` | – | Gemini API key (translation with `PROVIDER=gemini`, TTS voice, tutor) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model for translation, word details and the tutor |
| `GEMINI_CHECK_MODEL` | `gemini-3.8-flash` | Gemini model for manual checks |
| `GEMINI_TTS_MODEL` | `gemini-3.8-flash-lite-tts` | Gemini model for `/api/tts` (`gemini-3.8-flash-tts` also available) |
| `GEMINI_TTS_VOICE` | `Kore` | Default Gemini voice (e.g. `Puck`, `Charon`, `Aoede`) |
| `DICTIONARY_DIR` | `.cache/dictionaries` | Folder of the optional [dictionary indexes](docs/dictionary-check.md) (set empty to switch the check off) |
| `TTS_CACHE_DIR` | `.cache/tts` | Bounded persistent disk cache for synthesized TTS audio (set empty or `none` to disable disk writes) |
| `TTS_CACHE_MAX_ENTRIES` | `200` | Maximum number of cached TTS audio files on disk before oldest eviction |
| `TTS_CACHE_MAX_BYTES` | `67108864` | Maximum total bytes (64 MiB) for the disk TTS cache before oldest eviction |
| `SSE_HEARTBEAT_MS` | `15000` | Interval in ms for SSE `: ping` keepalive comments (`0` disables heartbeats) |
| `ALLOWED_ORIGINS` | – | Other websites that may use this server, for example `https://darkxex.github.io` (comma separated) |

Examples:

```bash
# Lighter model
OLLAMA_MODEL=gemma4:e2b node server.js

# Cloud alternative (optional)
PROVIDER=gemini GEMINI_API_KEY=your_key node server.js
```

On Windows PowerShell: `$env:OLLAMA_MODEL="gemma4:e2b"; node server.js`

## Troubleshooting

- **A "how to fix it" dialog appears when translating**: the app can't reach the translation server, Ollama, or the
  model. Follow the steps in the dialog (they are the same as steps 1–4 above) and press *Try again*.
- **"Could not connect to Ollama"**: Ollama isn't running. Start the app or run `ollama serve`.
- **"Model not installed"**: run `ollama pull gemma4:e4b` (or the model set in `OLLAMA_MODEL`).
- **The hosted page looks outdated**: force a reload with `Ctrl+F5`. Assets are versioned on every deploy, but
  a very old tab can still hold the previous page.
- **Very slow translations**: the model doesn't fit in your GPU/RAM. Try `gemma4:e2b`, close other heavy
  apps, and wait for the first (model loading) request.
- **No sound**: browsers block audio until you interact with the page. Click or press a key once.
- **The same text appears several times, or drawings are read as text** (for example a sign showing `T-T`):
  small models sometimes loop. The server already removes repeated regions and one-letter "emoticons", so
  just press Translate again if you still see it.
- **Text is cut off**: check **Menu → More → Capture area**. If text is still printing after the wait limit, press Space once the line is complete.

## How to try it

1. **Local desktop (Ollama):**
   ```bash
   ollama pull gemma4:e4b
   node server.js
   ```
   Open <http://localhost:3000>, load a `.gba` ROM you legally own, and press **Space** (or **Translate**).
2. **LAN / AYN Thor dual screen:**
   - Start `node server.js` (or with `HTTPS_KEY` + `HTTPS_CERT` / `tailscale serve --bg 3000` for secure-context LAN HTTPS).
   - Open the printed LAN URL on the top screen and `/panel?code=<CODE>` (from **Menu → Second screen**) on the bottom screen.
3. **Optional Gemini API (cloud vision + native TTS + tutor):**
   ```bash
   PROVIDER=gemini GEMINI_API_KEY=your_key node server.js
   ```
   Or start `node server.js` without env vars and enter a key in **Menu → More → AI & voice**.

## Tests

```bash
npm test          # = node --test (no dependencies to install)
npm run check     # syntax check of the server and browser scripts
```

When Chrome or Chromium is available, `npm test` checks the game layout at both screen sizes and four
scales with controls shown and hidden. It also checks dark-theme speaker contrast. Set `CHROME_BIN` to
the browser executable if needed. This test skips when the browser is unavailable.

For the optional dual-screen regression check, make Playwright available to Node and install Chrome.
Run `node scripts/check-thor.cjs` for a synthetic frame, or pass paths to private copies of your own GBA
games as arguments. Each supplied game runs in both screen assignments at scales 1, 1.5, 2 and 2.5 using a mock
provider and a virtual gamepad. The synthetic run also checks short and long Chinese and Japanese
lines at all three text sizes, including reloads, wrapping and word lookups, and that every control can be reached
with a gamepad alone. The script runs locally
and does not save captures. `node scripts/check-dictionary.cjs` does the same for the dictionary marker,
the word card and the credits.

### Verified vs. Untested

- **Verified automatically (Node `node --test` + Chrome DevTools browser E2E with local mocks and a synthetic ARM-loop test ROM):**
  - Server HTTP/HTTPS routes, CORS, input validation, SHA-256 translation cache, `/panel` pairing and SSE sync (`: ping`, `Last-Event-ID` header/query precedence, lightweight heartbeats).
  - Gemini request shapes, WAV/PCM TTS handling, persistent bounded disk TTS cache, and `cacheOnly: true` export reads.
  - Chinese parsing (Pinyin, tone numbers, Zhuyin), gamepad layout/axis-trigger mapping, 120 Hz frame pacer, textbox ROI cropping, rich Anki `.zip`/TSV/AnkiConnect flows, and full backup/restore (vocab, history, validated settings, SRAM, and IndexedDB save states) across `/` (`1920×1080`) and `/panel` (`1240×1080`).
- **Not verified live (requires user hardware/keys/desktop apps):**
  - Physical AYN Thor hardware (dual displays, built-in controls, Android Chrome multi-resume in the wild).
  - Live Google Gemini API (`GEMINI_API_KEY` is never set or stored in automated runs).
  - Live Ollama vision model inference (`gemma4:e4b` / `gemma4:e2b`).
  - Live desktop Anki / AnkiConnect add-on import.

## Project layout

```
server.js            Static server + API (translate, word, ask, tts, config, network-info, second-screen sync)
lib/gemini.js        Gemini API calls (generateContent, native-audio TTS)
lib/wav.js           PCM -> WAV for Gemini TTS (passes RIFF WAV intact)
lib/tts-cache.js     Bounded persistent disk + memory TTS audio cache
lib/dictionary/      Optional offline reading check (docs/dictionary-check.md)
lib/sessions.js      Pairing codes + Server-Sent Events between the main tab and /panel
public/app.js        UI, translation client, learning mode, save states, speed loop, settings
public/panel.*       Second-screen companion panel (/panel)
public/gamepad.js    Gamepad API mapping (Nintendo/Xbox layouts, stick, L2/R2 axis fallback, hotkeys)
public/chinese.js    Pinyin tone marks/numbers, tone colors, Zhuyin
public/dictionary.*  Marker and card line when the dictionary disagrees, Sources view
public/roi.js        Textbox sampling, wait and crop presets (240x160 GBA frame)
public/learning.js   Bounded dialogue context and two-page sentence checks
public/pacer.js      120 Hz-safe GBA frame pacer (59.73 fps) & multi-resume lifecycle state
public/anki.js       Word cards, Anki TSV/ZIP files, optional AnkiConnect
public/store.js      The database: saves, states, words and lines, the tab in use, copy of older data
public/backup.js     Backup file: export, complete check, import in one step
public/lingo-common.js  Shared browser helpers (voice with fallback, reading aids, Anki export, tutor box)
public/js/           gbajs emulator core (BSD-2) + savestate.js (own save-state support)
public/index.html, style.css
test/                node --test suite
docs/                Screenshots used in this README
Dockerfile, compose.yaml, .env.example   Docker setup
.github/workflows/pages.yml   Deploys public/ to GitHub Pages
```

## Credits and license

- OpenEmuLingo is released under the GPL-3.0 license (see `LICENSE`).
- Emulator core: [gbajs](https://github.com/endrift/gbajs) by Jeffrey Pfau, BSD-2-Clause
  (see `public/js/GBAJS-LICENSE.txt`).
- Optional dictionary data, downloaded by you and not part of this repository:
  [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) by its contributors, published by
  MDBG, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and
  [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project), the property of James
  William Breen and the Electronic Dictionary Research and Development Group, used under the
  [Group's licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0).
- Japanese word forms: rules from [Yomitan](https://github.com/yomidevs/yomitan) by the Yomitan Authors,
  GPL-3.0-or-later, modified (see `lib/dictionary/yomitan`).
- Not affiliated with Emulingo. This is an independent project with its own code.
- Please only play games you own.
