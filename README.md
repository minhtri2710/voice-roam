# Voice

Speech for the sessions of [Pi Roam](https://pi.dev), as a plugin of its own. It is being moved out of the plugin Bots and is
**not finished: the page part is written, but no browser has opened it yet.**

## What is there

- **Settings by place,** the nearest ones hold: listening, speaking, the language (Vietnamese or English), and which answers are
  to be read aloud. Everything is off after a fresh install. Admins of a place change them. The settings page also says what is
  missing on the machine, such as macOS or a speech model.
- **A microphone in the message box** of every session, for who may send there, and only one on a page. Without a hearing
  engine there is none. Talk live sends by itself after a pause and warns of that once in each session, on each device.
- **Reading aloud:** only answers to what the reader spoke, or every answer if the settings say so. What was spoken is told by
  comparing a message with what the server wrote down for the same person in the same session: at least half of those words have
  to be in it. What was written down counts for one message, then it is used up. This is kept in memory only, so after a restart
  nothing counts as spoken. People who may only read a session have no message box there, and so far nothing is read to them on
  the page; the server would allow it.
- **English and Vietnamese** on the page. Only a technical detail macOS gives with a failure stays as it comes.
- **Speech on the server,** copied from Bots: macOS's own recognizer and voices, and Hex if an Admin of this Pi chooses it.
  Only people use it. Hearing answers needs the right to read the session, dictating and talking live the right to send there.
  The server checks this, not only the page.
- **Taking over from Bots:** an Admin of this Pi can have Bots' listening, speaking and language of every place copied, and the
  choice of Hex. If one place can't be copied, Voice doesn't take over and names it; what was copied before it stays in Voice's
  settings, and asking again copies all anew. Nothing changes in Bots, and later changes don't flow back to it.

Bots isn't needed. While Bots runs, Voice does no speech before it has taken over. Beside a Bots that can't step aside yet it
does none at all, also when Bots was set back after a takeover; the settings then say "Update Bots first". If Bots is set back
while a page is open, that page should log one error (`registry_undeclared`), as Bots' table is gone. A model of it without a
page showed that; the page test counts it.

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
could step aside. `test/page.test.ts` needs both and a browser; its head says how to run it. It has not run yet. The folder
`voice/` comes from Bots; the commit that copied it names the commit it was copied from.

MIT, see `LICENSE` and `THIRD_PARTY_NOTICES.md`.
