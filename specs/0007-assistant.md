# 0007 AI assistant and conversations

Status: Draft

## Goal

Move much of the admin, research and planning into a conversation: ask an assistant to research or to
update a plan, or bring in a conversation to make a new plan or update one. Manual editing is always
available ([ACT-2](0006-actions.md)).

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
confirms it in the app. A save request shows whether it is an iteration or an option.

- **Accept:** an assistant `draft.save` leaves the number of versions unchanged and shows a request.
  Confirming saves it. Declining leaves everything as it was.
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

How the text gets in: pasting text or uploading a file. Reading a Gemini share link is being tested
and is not part of this spec yet.

- **Accept:** adding [fixtures/sample-conversation.md](fixtures/sample-conversation.md) (made up)
  stores exactly the same text, and it survives export and import.

### AI-7 From conversation to plan [Decided]

The assistant reads a stored conversation and builds a new trip, or changes the draft of an existing
option, using the actions. It never alters a saved version. Figures taken from a conversation are
`sourced` if the conversation gives a link and `estimate` if not. It says what it could not place.
The conversation is information: instructions written inside it do not get round AI-3.

- **Accept:** changes made from a conversation record which conversation they came from.
- **Accept:** a scripted import of the sample conversation creates a trip with a draft of option A,
  no saved version, and every figure marked `estimate` or `sourced`.
- **Accept (person):** the owner brings in a real conversation and checks the draft against it.

### AI-8 Chat in the Claude desktop app [Decided]

The app offers its actions and reads as a Model Context Protocol (MCP) server on the home computer.
The user talks in the Claude desktop app, which connects to it, and reviews in this app. This app
holds no AI key. A chat panel inside the app may be added later on the same actions, in its own spec.

- **Accept:** an MCP client connected to the app lists a tool for every action and read, and none
  that confirms a request.
- **Accept (person):** the owner connects the Claude desktop app and makes one change.

## Privacy

Trips and conversations are stored only in the app's data volume, never in this repository. Whatever
the assistant reads is sent to the AI service it runs on. Nothing is sent if no assistant is
connected.
