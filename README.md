# Voice

Speech for the sessions of [Pi Roam](https://pi.dev), as a plugin of its own. It is being moved out of the plugin Bots and is
**not finished: there is no microphone, no reading aloud and no settings page yet**, only the part on the server.

## What is there

- **Settings by place,** the nearest ones hold: listening, speaking, the language (Vietnamese or English), and which answers are
  to be read aloud. Everything is off after a fresh install. Admins of a place change them.
- **Speech on the server,** copied from Bots: macOS's own recognizer and voices, and Hex if an Admin of this Pi chooses it.
  Only people use it, each for sessions they may read, and talking live only where they may send.
- **Taking over from Bots:** an Admin of this Pi can have Bots' listening, speaking and language of every place copied, and the
  choice of Hex. If one place can't be copied, Voice doesn't take over and names it; what was copied before it stays in Voice's
  settings, and asking again copies all anew. Nothing changes in Bots, and later changes don't flow back to it.

Bots isn't needed. A Bots that can't step aside yet has to be updated before Voice can take over.

## Systems

Hearing and speaking need macOS on the machine Pi runs on; hearing needs macOS 26 and Apple's Command Line Tools. Elsewhere the
server says that there is no voice. It was tried on one Mac with an M1 Max only. Linux and Windows are untried.

## Development

```sh
npm install --ignore-scripts
npm run link    # links the Pi Roam installed on this machine
npm run check
npm test
```

`test/takeover.test.ts` also runs beside real Bots when `BOTS_OLD` and `BOTS_NEW` name folders of a Bots before and after it
could step aside. The folder `voice/` comes from Bots; the commit that copied it names the commit it was copied from.

MIT, see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
