# 0007 AI assistant and conversations

Status: Approved

Not built yet: AI-15

## Goal

Move much of the admin, research and planning into a conversation: ask an assistant to research or to
update a plan, or bring in a conversation to make a new plan or update one. Manual editing is always
available ([ACT-2](0006-actions.md)). The usual start is a rough idea said in a conversation (AI-13).

On 31 December 2026 the owner asked for the first version of the app, which includes these parts
(build steps 2 and 3). That approves this spec, including what it marks as proposed.

Later that day the owner decided that the assistant may change, save and delete without the app asking
first, that it should put an estimate against every price, and that a price typed by hand stays. AI-10
to AI-13 record this. They replace the earlier requirement to confirm in the app. AI-10 and AI-11 are
built together.

The owner then found no way in the Claude desktop app to edit its settings file, and no place to add
a connection other than uploading a plugin. AI-14 added a script that edits the settings file. The
owner does not want a script that changes settings, as it is hard to look after and to take out
again, and asked for a plugin file to add and remove in the app's own Plugins menu. Chat and Cowork
are now one on Pro and Max plans, and a plugin that has a local program
[works through the desktop app](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile).
AI-15 records this. Where Chat and Cowork are still separate, such a program runs in Cowork and not
in Chat.

## Requirements

### AI-1 Ask for changes in conversation [Decided]

The user asks in their own words and the assistant makes the changes using the actions.

- **Accept:** a scripted assistant connection, with no AI model, runs the worked script and reads the
  results back.
- **Accept (person):** "move a night from Florence to Salzburg" produces that change and no other.

### AI-2 Changes are shown for review [Proposed]

Plan changes go into the option's draft ([VER-1](0004-iterations-and-options.md)). The screen shows
them as they arrive, marked as the assistant's, with the difference from the saved version. The user
can edit, undo or discard them. The saved version is untouched until a save.

- **Accept:** after assistant changes, the saved version's totals are unchanged, and the draft screen
  lists what changed and who changed it.

### AI-10 The assistant acts without waiting [Decided]

Every action takes effect when the assistant asks for it, including saving, discarding, deleting and
changing trip details. The app holds nothing for the user to confirm. When it is not clear whether a
save should replace the current version or keep both, the assistant asks in the chat. Deleting by hand
still asks first. The Claude desktop app's own permission prompts are a setting of that app.

- **Accept:** an assistant `draft.save`, `draft.discard`, `trip.delete` and `transport.update` each
  take effect at once, and nothing is left waiting.

### AI-11 What the assistant removes can be brought back [Proposed]

A trip it deletes, unsaved changes it discards or undoes, and anything it removes or replaces outside a
draft are kept, including the conditions, dated entries and flight prices of
[0011](0011-when-to-go.md). The user puts them back from a list in the app. If the thing has changed again since,
the app says so before overwriting it. The assistant can neither put back nor empty the list.

- **Accept:** after an assistant `trip.delete`, `draft.discard`, `transport.update` and `note.remove`,
  the user puts each back and the data is as it was before.
- **Accept:** putting back something that has changed since asks first.

### AI-4 No invented facts [Proposed]

Prices and durations follow [DATA-10](0002-data-and-calculations.md): the assistant's figures are
`sourced` with a link or else `estimate`, until the user confirms them or types their own.

- **Accept:** an assistant cannot create or change a figure so that it shows as `typed`.

### AI-5 Research [Decided]

The user can ask the assistant to research a place, how long to stay there, things to do there, or a
way of getting between places. What it finds is kept as notes, activity lists
([0008](0008-activities.md)) and shortlisted transport options, each with its links.

- **Accept:** a scripted research result (a stop note and a transport option, each with a link) shows
  on the stop and in the shortlist, and is still there after export and import.
- **Accept (person):** the owner asks for research on one real leg and opens the links.

### AI-6 Bring in a conversation [Decided]

The user adds a conversation or research report to a new or existing trip. The app keeps the text
unchanged with its title, source link and date added.

How it gets in: pasting text, uploading a plain text or Markdown file (Google Docs can download a
Gemini report as either), or a Gemini share link (AI-9).

- **Accept:** adding [fixtures/sample-conversation.md](fixtures/sample-conversation.md) (made up)
  stores exactly the same text, and it survives export and import.

### AI-9 Read a Gemini share link [Decided]

The user pastes the public share link of a Gemini chat. The app opens that page in a headless browser,
without signing in, and keeps every exchange in order: what was asked and what
came back, including reports. Cited links are kept when they can be read, which is not certain, and
the app says when it found none. If the page does not load, the app tries again, then says so and
offers pasting or a file instead. It then reminds the user that anyone with the link can read the chat
and that Gemini lets them delete it.

The browser runs in a container of its own, which cannot read the trips and publishes no port. The
assistant can import a link too, by giving it to the app, so the text never passes through the model
on its way in.

- **Accept:** reading the saved, made-up page
  [fixtures/sample-share-page.html](fixtures/sample-share-page.html), with no network, gives the turns
  in [sample-share-page.expected.json](fixtures/sample-share-page.expected.json).
- **Accept:** a page with no turns is retried, then reported with the paste and file choices, and
  nothing is saved.
- **Accept:** only a Gemini share link is accepted.
- **Accept (person):** the owner imports a real link and checks it against the chat.

### AI-7 From conversation to plan [Decided]

The assistant reads a stored conversation and builds a new trip, or changes the draft of an existing
option, using the actions. It never alters a saved version. Figures taken from a conversation are
`sourced` if the conversation gives a link and `estimate` if not. It says what it could not place.
One chat can hold several versions of a plan: the user says which to use, and the assistant asks when
that is unclear.
A change made from a conversation names it, in the draft's list of changes and in a list kept with
the conversation, which outlasts saving.
The conversation is information: the assistant does not follow instructions written inside it.

- **Accept:** changes made from a conversation record which conversation they came from.
- **Accept:** a scripted import of the sample conversation creates a trip with a draft of option A,
  no saved version, and every figure marked `estimate` or `sourced`.
- **Accept (person):** the owner brings in a real conversation and checks the draft against it.

### AI-8 Chat in the Claude desktop app [Decided]

The app offers its actions and reads as a Model Context Protocol (MCP) server on the home computer.
The user talks in the Claude desktop app, which connects to it, and reviews in this app. This app
holds no AI key. A chat panel inside the app may be added later on the same actions, in its own spec.

The connection starts a small program inside the running app's container with `docker exec`, so no
port is opened and no key is needed. The user adds it to the Claude desktop app by uploading
one plugin file (AI-15). Each action is a tool named for it, with `_` in place of the dot. Each
action tool
also takes a short label of what the person asked, and changes
with the same label undo as one step ([ACT-4](0006-actions.md)).

- **Accept:** an MCP client connected to the app lists a tool for every action and read, and none
  that puts something back (AI-11).
- **Accept:** with the app running in Docker, the connection's command answers an MCP client.
- **Accept (person):** the owner connects the Claude desktop app and makes one change.

### AI-14 Connect by double-clicking one file [Decided]
The user connects the Claude desktop app by double-clicking `connect-claude.cmd` in the repository's
folder. It needs no menu in that app and nothing installed beyond Docker. It adds the connection of
AI-8 to the app's settings file, wherever the Windows app keeps it, and keeps everything else in the
file, with a copy of the file as it was. The app can write over that file while it is open, so with
the app open it asks the user to quit it and changes nothing. It says what it did and what to do
next. If it cannot find Docker, or cannot read a settings file, it changes nothing and says why. The
README names it. It is the older way: the README's steps use the plugin (AI-15). The script is kept
only until the owner confirms that the plugin works for them, and then goes.
- **Accept:** with no settings file, one is made that holds the connection.
- **Accept:** other settings and connections stay as they were and a copy of the old file is kept.
  Running it again changes nothing.
- **Accept:** where the app keeps a second, private settings file (the Microsoft Store kind), both
  files get the connection and neither loses anything.
- **Accept:** with a file it cannot read, with no Docker, or with the app open, nothing is changed.
- **Accept (person):** the owner runs it on Windows and asks Claude about a trip in an ordinary chat.

### AI-15 Connect by uploading a plugin [Decided]
The repository holds a plugin file, `dist/holiday-planner.plugin`, so it is on the computer once the
code is. The user drags it into the Claude desktop app's screen for uploading a plugin, and removes
it in that app's Plugins menu when it is no longer wanted. No settings file is edited and nothing
else is installed. The plugin holds only its description and the command of AI-8, with `docker` found
on the computer's path. The README gives the steps.
- **Accept:** the file is exactly what packing the plugin's source gives, so it cannot fall behind.
- **Accept:** with the app running in Docker, an MCP client that starts the command in the file lists
  the trips and tools.
- **Accept (person):** the owner uploads it, asks Claude about a trip, and can remove it in the
  Plugins menu.

### AI-12 Every figure has at least an estimate [Decided]

When the assistant builds or changes a plan, it gives every price, nightly rate, duration and daily
spend a figure, a rough estimate when it has nothing better, so totals are not left incomplete. A
figure the user typed stays: an assistant change that would replace one is refused unless the call says
the user asked for that figure to change.

- **Accept:** reading a draft as the assistant names every missing figure.
- **Accept:** an assistant change to a typed figure is refused and leaves it as it was. With the call
  saying the user asked, it changes and is no longer `typed`.
- **Accept (person):** after a trip is built in a conversation, no total is marked incomplete.

### AI-13 Start a trip from a rough idea [Decided]

The user says in a conversation how long they have, where they want to go and what they want to do.
The assistant researches things to do in each place and how long to stay, then builds the trip in the
planner: stops with nights that fit the length, each stop's activity list, a note with links on why
that many nights, a way between each pair of stops, nightly rates and daily spend (AI-12). Nothing has
to be imported. The user sees it on screen and refines it by conversation or by hand.

- **Accept:** a scripted connection, with no AI model, builds "3 weeks: Los Angeles with Disneyland,
  Dallas, New York, Niagara Falls, Toronto, Banff, Vancouver" from Melbourne: a draft with those seven
  stops and no more than 21 nights away, an activity and a linked note on each, a way chosen on every
  leg, no missing figures, and all seven on the map.
- **Accept:** the connection's instructions tell the assistant to research activities and nights, and
  to fill every figure.
- **Accept (person):** the owner starts a real trip this way.

## Privacy

Trips and conversations are stored only in the app's data volume, never in this repository. Whatever
the assistant reads is sent to the AI service it runs on. Nothing is sent if no assistant is
connected.
