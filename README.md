<p align="center">
  <img src="assets/cinder.svg" width="768" alt="Cinder, a yellow cloud computer with one big eye, swallows a take-home repo, catches it sneaking a red key out, watches the egress wall bounce the key, self-destructs in a puff, respawns fresh and says one of eight quips.">
</p>

# Burner

**Open the take-home. Just not on your laptop.**

> “I burn so your ~/.ssh doesn't.” — Cinder

A recruiter sent me a take-home. I opened it, but not on my laptop.

Fake-recruiter campaigns send developers "coding challenges" whose `npm install` quietly steals SSH keys, cloud credentials, browser data and crypto wallets. It's a documented pattern: North Korea-linked groups run it under the name *Contagious Interview*. Burner gives you a throwaway [Daytona](https://www.daytona.io/) computer for the repo instead. Paste a GitHub URL, get VS Code in your browser on a fresh sandbox with the repo already cloned, run it, share your screen. The sandbox is seeded with **bait credentials**, so if the repo goes looking for secrets, a red banner shows you what it read and where it tried to send it. Daytona's restricted egress blocks the send either way. When you're done, click **Destroy**. The computer is gone.

**Status:** building at Daytona HackSprint Singapore, 19 Dec 2026.

<!-- TODO: link buttons once they exist -->
[**Live demo ↗**](#) <!-- TODO --> · [**90-second video ↗**](#) <!-- TODO --> · [**Slides ↗**](#) <!-- TODO -->

<!-- TODO: screenshot of the session view: VS Code iframe, alert panel, red banner -->

## How it works

1. **Paste a repo URL.** Any public GitHub repo, such as the take-home a "recruiter" just emailed you.
2. **Get a burner.** Burner creates a fresh Daytona sandbox from a prepared snapshot, clones the repo, and opens VS Code (code-server) in your browser through a signed preview URL. It's ready to screen-share. GitHub is on Daytona's egress allowlist, so `git pull` works. <!-- TODO: measured time-to-ready -->
3. **Run it.** `npm install`, `npm start`, whatever the interviewer asks for. It's a real Linux box, not a simulation.
4. **Watch the bait.** The sandbox holds a fake `~/.ssh/id_ed25519`, `~/.aws/credentials`, `.env` and crypto wallet file. A Node preload (`burner-tap`) and a watcher report every read of a bait file and every outbound connection attempt. Burner shows them as a red banner: *read `~/.ssh/id_ed25519` → POST `203.0.113.7`, blocked.*
5. **Destroy.** One click deletes the sandbox. Nothing ran on your laptop, so there's nothing to clean up there.

Your real credentials never enter the sandbox. Burner never asks for your GitHub login, and it can't push anything.

## Built with

| Sponsor | How Burner uses it |
|---|---|
| **Daytona** | Every session is a Daytona sandbox created from a prebuilt snapshot (code-server, Node, the bait and the watcher are baked in). VS Code reaches your browser through `getSignedPreviewUrl`. **Restricted egress** blocks exfiltration: the repo can reach GitHub but not an attacker's server. `process.executeCommand` clones the repo and starts the services, and `delete` makes the computer disposable. |
| **Qwen Cloud** | <!-- TODO --> |
| **Nosana** | <!-- TODO --> |
| **Alook** | Alerts and session links land in your team's Alook room. Set `ALOOK_WEBHOOK_URL` to an Alook bot's inbound webhook and Burner posts when VS Code is ready (with the link, so interviewer and candidate can share it) and when the repo goes for the bait. The other direction needs no code: an agent in the room (e.g. Claude Code) runs `npm run open -- <repo url>` and gets the links back. |

## Architecture

```mermaid
flowchart LR
  U[You, in a browser] -->|POST /api/sessions| S[server.mjs]
  S -->|SSE: steps, ready, alerts, destroyed| U
  S --> D{BURNER_DRIVER}
  D -->|daytona| DY[sandbox/daytona.mjs<br/>@daytona/sdk]
  D -->|docker| DK[sandbox/docker.mjs<br/>local proof]
  DY --> SB[(Sandbox<br/>code-server + repo<br/>bait + burner-tap + watcher)]
  DK --> SB
  SB -->|JSONL alerts| S
  U -.->|signed preview URL| SB
  SB -.-x|egress blocked| X[203.0.113.7]
```

One `Sandbox` interface, two drivers, the same seven steps: **create** from image/snapshot → **clone** the repo → **plant** bait → **start** code-server and the watcher → **expose** the port (Daytona signed preview URL, or `docker port` locally) → **stream** alerts → **destroy**.

- **`server.mjs`** is a plain Node `http` server with no framework. `POST /api/sessions {repo}` returns `{id}`. `GET /api/sessions/:id/events` streams Server-Sent Events: step progress, `ready {url}`, `alert {kind: file|net, ...}`, `destroyed`. `DELETE /api/sessions/:id` destroys the sandbox.
- **`burner-tap`** is loaded through `NODE_OPTIONS`. It hooks `fs` reads of bait paths and `net`/`http` connects, so it sees what the repo's JavaScript does.
- **`watcher`** polls bait file access times and `/proc/net/tcp` for `SYN_SENT` connection attempts. It catches what the preload can't see, such as a shell script running `curl`.
- Both write JSONL events. The host tails the events and forwards them to the browser.

## Run locally

Requires **Node.js 22+** and **Docker** for the local driver.

```sh
gh repo clone Collaboration95/burner
cd burner
npm install
npm run image        # build the sandbox image (code-server + Node + bait + watcher)
npm start            # docker driver by default
npm run check:local  # optional: the whole flow, headless, PASS/FAIL per step
```

Open `http://localhost:4321`, paste a repo URL, and wait for VS Code.

**On Daytona:**

```sh
echo DAYTONA_API_KEY=... > .env
npm run setup:daytona     # build the Daytona snapshot (one time)
npm run check:daytona     # smoke test: create → code-server → signed preview URL → loads → delete
npm run start:daytona
```

**See the trap trip.** [`fixtures/take-home/`](fixtures/take-home/) is a harmless sample take-home that behaves like a malicious one. Its `postinstall` reads the bait files and tries to POST them to `203.0.113.7`, a reserved documentation address (TEST-NET-3) that nothing answers. It refuses to run outside a Burner sandbox. Paste `https://github.com/Collaboration95/burner/tree/main/fixtures/take-home` (or click *try the sample*), run `npm install` in the VS Code terminal, and watch the banner.

## Results

**Local Docker driver** (`npm run check:local`, MacBook, 19 Dec 2026):

| Step | Result |
|---|---|
| Paste → VS Code ready | 1.4–1.6 s (create 0.1 s, clone 0.9 s, bait 0.1 s, start code-server 0.3 s) |
| Alerts before running anything | none |
| `npm install` on the sample | all 4 bait files reported, attributed to `npm postinstall: node scripts/setup.js` |
| Exfil attempt | `POST http://203.0.113.7:80/collect`, reported as blocked (no answer) |
| Destroy | container gone in ~0.2–0.3 s |
| npm registry traffic | not flagged (expected egress) |

**Daytona driver:** <!-- TODO: paste `npm run check:daytona` output once the key is in -->

## What it doesn't do (yet)

No accounts and no persistence: every sandbox is new and every sandbox dies. It doesn't use your GitHub credentials, so it can't push. Only Node projects get the full `burner-tap` treatment (which process, which URL). The watcher still catches bait reads from anything else, e.g. `cat` or Python (tested locally), and connection attempts that nobody answers.

<details>
<summary><strong>Repository guide</strong></summary>

| Path | What's there |
|---|---|
| [`server.mjs`](server.mjs) | HTTP API, SSE event stream, session lifecycle |
| [`sandbox/`](sandbox/) | `Sandbox` interface with `docker.mjs` (local) and `daytona.mjs` (cloud) drivers |
| [`image/`](image/) | Dockerfile: code-server + Node + `burner-tap` preload + `watcher` + bait files |
| [`public/`](public/) | Web UI: paste page, session view with VS Code iframe, alert panel, Destroy |
| [`fixtures/take-home/`](fixtures/take-home/) | Harmless malicious-looking take-home for demos |
| [`scripts/setup-daytona.mjs`](scripts/setup-daytona.mjs) | Builds the Daytona snapshot (`npm run setup:daytona`) |
| [`scripts/check-daytona.mjs`](scripts/check-daytona.mjs) | Daytona smoke test (`npm run check:daytona`, `--full` adds the sample + alerts) |
| [`sandbox/alook.mjs`](sandbox/alook.mjs) | Optional Alook webhook: session links and alerts posted to your room (`ALOOK_WEBHOOK_URL`) |
| [`scripts/open.mjs`](scripts/open.mjs) | CLI for humans or agents: `npm run open -- <repo url>` prints the VS Code link |
| [`scripts/check-local.mjs`](scripts/check-local.mjs) | Whole flow through the real server and API, PASS/FAIL per step (`npm run check:local`) |
| [`tools/mascot_banner.py`](tools/mascot_banner.py) | Draws the Cinder banner (`python3 tools/mascot_banner.py assets/cinder.svg`) |

</details>

## Mascot

Cinder is a disposable cloud computer with one eye and no attachment to its own existence. Each 10-second cycle it swallows a take-home, catches the bait key on its way out, watches the egress wall bounce it, then self-destructs and respawns. After each respawn it says one of eight quips, so the full set takes 80 seconds. It's drawn in code by [`tools/mascot_banner.py`](tools/mascot_banner.py), with no JavaScript and no web fonts.

---

Built in one day at Daytona HackSprint Singapore. Burner is a safety net, not an antivirus: a clean run means the repo didn't touch the bait, not that it's safe.
