# Changelog

## [Unreleased]

- Added: voice settings by place, all off at first.
- Added: speech on the server, copied from the plugin Bots. Dictating and talking live need the right to send in the session.
- Added: a microphone in the message box of every session, and the settings page.
- Added: only answers to what the reader spoke are read aloud, unless the settings say every answer. What Talk live
  sends always counts; dictated words count for the same person in the same session, and for one message.
- Added: everything on the page in Vietnamese too.
- Added: Talk live runs without the echo canceller on headphones, reads what the agent writes before a tool call at once, and asks
  for short spoken answers to what it sent.
- Added: the screen stays on during Talk live, where the browser allows it, so a phone that locks itself doesn't end the talk.
- Added: on a Mac, Cmd+Shift+E starts and ends Talk live; Pi's keyboard shortcuts can change it.
- Added: while Talk live reads an answer, a button beside the microphone stops the reading without ending the talk.
- Added: Talk live warns once in each session that it sends by itself.
- Fixed: a double press on "Start talking" no longer presses what lies behind the box. For 0.6 seconds after it, no press of a
  finger or the mouse counts anywhere on the page; keys do.
- Fixed: a double press on the microphone starts the talk and leaves it on; it used to end it again at once.
- Added: an Admin of this Pi can fetch VieNeu, a Vietnamese voice, choose its speaker after a sample, and remove it. It reads
  answers, in Talk live too; when it can't, macOS reads and the page says so. While the Admin talks live, the sample is off.
- Added: what the reader says while the first sentence of an answer is still being made is heard, and a message typed during a
  talk ends the reading.
- Fixed: answering a decision card of the plugin Inbox during Talk live no longer ends the reading, and the answer that follows
  is read, also with only spoken messages answered aloud, and wherever the reader answers it, such as on their
  phone. So is the answer to a card they answered just before the talk, if the agent takes it up only during the talk. A typed message, and a card somebody else answers, still end it.
- Fixed: Talk live says "Part of this answer wasn't read aloud." when a sentence couldn't be read or played, once for each
  answer; it used to leave the sentence out without a word.
- Fixed: Talk live left out the first sentences of an answer when a try before it was broken off and left no text in the chat.
- Added: with only spoken messages answered aloud, Talk live reads an answer to its end, also when a subagent's report or other news
  arrives meanwhile.
- Added: Voice does no speech beside Bots before it has taken over, and none beside a Bots that can't step aside.
- Added: an Admin of this Pi can have the voice settings of Bots copied. If one place fails, Voice doesn't take over and
  names it.
