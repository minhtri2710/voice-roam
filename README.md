# Voice

Speech for the sessions of [Pi Roam](https://pi.dev), as a plugin of its own. It is being moved out of the plugin Bots and is
**not finished.** The page was tried in a headless Chromium with a stand-in for the microphone, not by hand.

## What is there

- **Settings by place,** the nearest ones hold: listening, speaking, the language (Vietnamese or English), and which answers are
  to be read aloud. Everything is off after a fresh install. Admins of a place change them. The settings page also says what is
  missing on the machine, such as macOS or a speech model.
- **A microphone in the message box** of every session, for who may send there, and only one on a page. Without a hearing
  engine there is none. Talk live sends by itself after a pause and warns of that once in each session, on each device.
- **Reading aloud:** only answers to what the reader spoke, or every answer if the settings say so. What Talk live sends carries a
  mark and always counts as spoken. Dictated text that a person sends is told by comparing the message with what the server wrote
  down for the same person in the same session: at least half of those words have to be in it, and they count for one message.
  Both are kept in memory only, so after a restart nothing counts as spoken. People who may only read a session have no message
  box there, and so far nothing is read to them on the page; the server would allow it.
- **While somebody talks live:** with headphones the microphone runs without the browser's echo canceller, which can swallow the
  own voice while an answer plays. Headphones are known by the name of the default output, which not every browser tells; without
  a name the canceller stays on. What the agent writes before a tool call is read at once. And the agent is asked for
  short spoken answers to what Talk live sent, if answers are read aloud, also when the talk ends before the answer. As soon as
  a typed message or anything else is part of what it answers, it isn't. If only what the reader spoke is read aloud, what the
  agent writes after a subagent's report or other news joined its running work isn't read either, as with ordinary answers.
- **English and Vietnamese** on the page. Only a technical detail macOS gives with a failure stays as it comes.
- **Speech on the server,** copied from Bots: macOS's own recognizer and voices, and Hex if an Admin of this Pi chooses it.
  Only people use it. Hearing answers needs the right to read the session, dictating and talking live the right to send there.
  The server checks this, not only the page.
- **VieNeu, a Vietnamese voice to fetch:** an Admin of this Pi can have [VieNeu-TTS-Rust](https://github.com/vuisme/VieNeu-TTS-Rust)
  0.2.8, its q8 model and a word list fetched from GitHub and Hugging Face, about 265 MB, all under Apache-2.0, and remove them
  again. None of it is in this repository. Whether all the people whose voices it imitates agreed is disputed; the settings say so
  before anything is fetched. Each file has a fixed address, size and SHA-256, and anything else is refused. The Admin chooses
  the voice and its speaker for the whole Pi, after a short sample, which is off while they talk live. It reads Vietnamese answers on the machine Pi runs on. When
  it is missing, busy, fails or takes over 15 s, macOS reads and the page says so. In Talk live it reads sentence by sentence
  and has 6 s for each; after a sentence it couldn't read, macOS reads until the reader's next spoken message, and where macOS's
  Vietnamese voice isn't installed nobody does. The page says either once in a talk.
- **Taking over from Bots:** an Admin of this Pi can have Bots' listening, speaking and language of every place copied, and the
  choice of Hex. If one place can't be copied, Voice doesn't take over and names it; what was copied before it stays in Voice's
  settings, and asking again copies all anew. Nothing changes in Bots, and later changes don't flow back to it.

Bots isn't needed. While Bots runs, Voice does no speech before it has taken over. Beside a Bots that can't step aside yet it
does none at all, also when Bots was set back after a takeover; the settings then say "Update Bots first". If Bots is set back
while a page is open, that page logs one error (`registry_undeclared`), as Bots' table is gone, and goes on working.

## Systems

Hearing and speaking need macOS on the machine Pi runs on; hearing needs macOS 26 and Apple's Command Line Tools. Elsewhere
the server says that there is no voice, unless VieNeu reads Vietnamese: it has programs for macOS and Linux (arm64 and x64) and
Windows (x64). Without macOS nothing can stand in for it. All was tried on one Mac with an M1 Max only. VieNeu's programs for
Macs with Intel, Linux and Windows were never run: only their checksums and the lists of what is in them were compared.

On a Mac VieNeu gets the text through its input. On Linux and Windows it gets it in a temporary file in Voice's own folder in
Pi's cache, which is deleted after each answer, also after a failure or the time limit. What a crash of the server left there is
deleted at the next start.

VieNeu doesn't notice a damaged model and reads wrong sound with it. So its files are compared with their SHA-256 once after
each start of Pi, before the first use; until that is done macOS reads. If one differs, VieNeu counts as missing and the settings
say so.

## Development

```sh
npm install --ignore-scripts
npm run link    # links the Pi Roam installed on this machine
npm run check
npm test
```

`test/takeover.test.ts` also runs beside real Bots when `BOTS_OLD` and `BOTS_NEW` name folders of a Bots before and after it
could step aside. `test/page.test.ts` and `voice/test/browser.test.ts` need both and a browser; their heads say how to run
them. `vieneu/test/settings.test.tsx` and `voice/test/live-panel.test.tsx` need a browser too. The tests use a stand-in for VieNeu and fetch nothing. The folder `voice/` comes from Bots; the commit that copied it names the commit it was copied from.

MIT, see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
