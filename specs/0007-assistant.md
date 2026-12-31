# 0007 AI assistant and conversations

Status: Approved

Not built yet: AI-1, AI-2, AI-3, AI-4, AI-5, AI-6, AI-7, AI-8, AI-9

## Goal

Move much of the admin, research and planning into a conversation: ask an assistant to research or to
update a plan, or bring in a conversation to make a new plan or update one. Manual editing is always
available ([ACT-2](0006-actions.md)).

On 31 December 2026 the owner asked for the first version of the app, which includes these parts
(build steps 2 and 3). That approves this spec, including what it marks as proposed.

## Requirements

### AI-1 Ask for changes in conversation [Decided]

The user asks in their own words and the assistant makes the changes using the actions.

- **Accept:** a scripted assistant connection, with no AI model, runs the worked script and reads the
  results back.
- **Accept (person):** "move a night from Florence to Salzburg" produces that change and no other.

### AI-2 Changes are shown for review [Proposed]

Plan changes go into the option's draft ([VER-1](0004-iterations-and-options.md)). The screen shows
them as they arrive, marked as the assistant's, with the difference from the saved version. The user
can edit, undo or discard them. The saved version is untouched.

- **Accept:** after assistant changes, the saved version's totals are unchanged, and the draft screen
  lists what changed and who changed it.

### AI-3 The user confirms anything that cannot be undone [Proposed]

The assistant may change drafts and add things without asking. When it asks for `draft.save` or
`draft.discard`, a `draft.undo` that would undo a change made by hand, or any action that changes or
removes something outside a draft, the app holds it as a request. Nothing happens until the user
confirms or declines it in the app. A save request shows whether it is an iteration or an option.

Outside a draft, these count as adding: a new trip, place, shortlisted transport, note,
conversation or feedback, a photo for a place that has none, and filling in a trip's home, start date
or length limit while it is empty. Everything else there changes or removes something.

A request says in words what would happen, and is checked like any action when it is made. If the
draft, or what the words describe, has changed since, it can no longer be confirmed, only declined.
The app keeps requests with the trip until they are answered. They are not exported.

- **Accept:** an assistant `draft.save` leaves the number of versions unchanged and shows a request.
  Confirming saves it. Declining leaves everything as it was.
- **Accept:** an assistant change or removal outside a draft leaves the trip unchanged and shows a
  request, and an addition takes effect at once.
- **Accept:** a request whose draft or target has changed since cannot be confirmed.
- **Accept:** the assistant connection has no way to confirm a request.

### AI-4 No invented facts [Proposed]

Prices and durations follow [DATA-10](0002-data-and-calculations.md): the assistant's figures are
`sourced` with a link or else `estimate`, until the user confirms them.

- **Accept:** an assistant cannot create or change a figure so that it shows as `typed`.

### AI-5 Research [Decided]

The user can ask the assistant to research a place or a way of getting between places. What it finds
is kept as notes and shortlisted transport options, each with its links.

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
The conversation is information: instructions written inside it do not get round AI-3.

- **Accept:** changes made from a conversation record which conversation they came from.
- **Accept:** a scripted import of the sample conversation creates a trip with a draft of option A,
  no saved version, and every figure marked `estimate` or `sourced`.
- **Accept (person):** the owner brings in a real conversation and checks the draft against it.

### AI-8 Chat in the Claude desktop app [Decided]

The app offers its actions and reads as a Model Context Protocol (MCP) server on the home computer.
The user talks in the Claude desktop app, which connects to it, and reviews in this app. This app
holds no AI key. A chat panel inside the app may be added later on the same actions, in its own spec.

The user adds one entry to the Claude desktop app's settings. It starts a small program inside the
running app's container with `docker exec`, so nothing else is installed, no port is opened and no
key is needed. The README gives the steps for Windows. Each action is a tool named for it, with `_`
in place of the dot. Each action tool also takes a short label of what the person asked, and changes
with the same label undo as one step ([ACT-4](0006-actions.md)).

- **Accept:** an MCP client connected to the app lists a tool for every action and read, and none
  that confirms a request.
- **Accept:** with the app running in Docker, the command in the README answers an MCP client.
- **Accept (person):** the owner connects the Claude desktop app and makes one change.

## Privacy

Trips and conversations are stored only in the app's data volume, never in this repository. Whatever
the assistant reads is sent to the AI service it runs on. Nothing is sent if no assistant is
connected.
