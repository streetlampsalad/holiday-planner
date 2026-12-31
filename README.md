# Holiday Planner

An app for planning and comparing holiday ideas. It runs only on your own computer. Built spec first.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) running. In this folder:

```sh
docker compose up -d
```

Then open <http://localhost:8080>. The first start takes a few minutes while it builds.

| To | Run |
| --- | --- |
| Stop it | `docker compose down` |
| Update after pulling new code | `docker compose up -d --build` |
| Use another port | set `APP_PORT`, for example in a `.env` file: `APP_PORT=9000` |
| Run every check | `docker compose run --rm --build verify` |

Your trips are kept in a Docker volume on this computer, and survive stops and updates. `docker compose
down -v` deletes them. To back a trip up, open it and choose **Export**; **Import a backup** on the home
page brings it back.

The map uses the free OpenFreeMap basemap over the internet. Without a connection it shows a plain
outline map, and everything else works.

Where you haven't typed a price, the app puts in a rough estimate marked with `~`, and says what it is
based on. Open a stop to turn its daily spend up or down, or to say how you'll live there. A price you
type is never replaced by an estimate. Activities stay blank until you or Claude price them.

Prices stay in the currency you enter them in, and the app converts them to the trip's currency. It
gets exchange rates from [Frankfurter](https://frankfurter.dev), a free service with central bank
rates, and sends it only the currency it wants rates for. Without a connection it uses the last rates it got.

## Plan by chatting with Claude

The Claude desktop app can read your trips and change them for you. It needs no API key. The planner
must be running.

1. In the Claude desktop app, open **Settings**, then **Developer**, then **Edit Config**. On Windows
   you can open Settings from the menu at the top left of the Claude window.
2. Add this to the file. If it already has other settings, keep them and add only the `mcpServers`
   part inside the outer braces.

   ```json
   {
     "mcpServers": {
       "holiday-planner": {
         "command": "docker",
         "args": ["exec", "-i", "holiday-planner-app-1", "node", "src/mcp/main.ts"]
       }
     }
   }
   ```

3. Save the file. Quit Claude completely (right click its icon by the clock, then **Quit**) and open
   it again.
4. Ask it something, such as "What trips do I have in the holiday planner?" and allow the tool when
   it asks. If it offers to always allow a tool, choosing that stops it asking again.

To start a trip, just describe it. For example: "I want a 3 week trip from Melbourne: LA with
Disneyland, then Dallas, New York, Niagara Falls, Toronto, Banff and Vancouver. Research things to do
and how long to stay in each, and put it in the planner." Then keep refining it by asking, or by hand.

Claude changes, saves and deletes straight away, and you see it in the planner. What it deleted or
overwrote is listed there under **Removed or replaced by the assistant** (on the trip and its plan) and
**Deleted by the assistant** (on the home page), with a **Put back** button. It puts a rough estimate
against every price it cannot source. A price you typed yourself stays unless you ask Claude to change
it. What Claude reads, including your trips, is sent to the service it runs on.

If it does not connect:

- Check Docker Desktop and the planner are running, then quit and reopen Claude.
- If Claude cannot find `docker`, use its full path as `command`:
  `"C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe"`.
- If nothing changes on Windows, your Claude app may read a different file from the one **Edit
  Config** opens. Look for `claude_desktop_config.json` under
  `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude` and edit that one.
- Claude keeps its connection logs in `%APPDATA%\Claude\logs`.

## When to go

On a plan, choose **When to go**. It shows what leaving on a date would mean at each stop: weather,
crowds, cost, holidays and events, with what is for and against. Compare up to four dates, or see all
twelve months at once. It never picks for you or refuses a date.

It starts empty. In **Places and flights**, **Get weather** fills in past weather and **Get crowds**
does crowd levels for places in Europe (set the place's region first). In **Holidays and events**,
**Get holidays** adds public and school holidays, and you can add events yourself. These lookups need
the internet and send only a place's position, country or region. Or ask Claude: "When would May and
September differ for this trip?" Its crowd and cost levels are rough, and are marked `~`.

## Bring in a Gemini chat or a report

To start a new trip from a chat, choose **New trip from a conversation** on the home page. To add to
a trip you already have, open it and find **Conversations and research**. Add a chat with its
**Gemini link** (in Gemini, share the chat and copy the public link), by pasting text, or, on the
trip's page, by uploading a `.md` or `.txt` file.
Anyone with a share link can read the chat, so delete the link in Gemini afterwards. Then ask Claude
something like "Make a trip from the chat in the Japan trip". You can also give Claude the link
itself and ask it to import it.

Reading a link uses a second small container with its own browser. It cannot read your trips. The
first build downloads a browser, so it takes longer.

## Photos

Each place and activity gets a photo by itself, from Wikipedia and Wikimedia Commons. It is free and
needs no account. Click a photo to pick another, use your own file, or remove it. The app keeps a
copy, so photos show without internet, and larger copies for presenting on a 4K TV. Only the name being looked up, with its place, is sent.

A large new trip fills in over several minutes, because Wikimedia limits programs that do not say how
to reach their owner. Two settings can go in a file named `.env` in this folder, followed by
`docker compose up -d`:

- `PHOTO_CONTACT=you@example.com` sends that address to Wikimedia with each request, which makes it
  much faster.
- `PHOTO_LOOKUP=off` stops looking for photos.

## Present from your phone

The app is only reachable from the computer it runs on. To open a presentation on your phone or
another device at home, and give feedback from it, turn on home network sharing once. In PowerShell,
find this computer's home network address with `ipconfig` (the "IPv4 Address" line). Put it in a file
named `.env` in this folder:

```
PRESENT_BIND=192.168.x.x
```

Then run `docker compose up -d`. In the app, press **Present**, open "Open on a phone or another
device at home" and scan the code. If Windows asks whether Docker may accept connections, allow it on
private networks. Only presenting and feedback are offered to other devices, and only with that link.
If the computer's address changes, update `.env`; the app does not start with an address the computer
does not have.

### Show it on the TV, with your phone as the remote

The same panel shows a short TV address. Open it in the TV's web browser and bookmark it. Then scan
the code with your phone and press **Show on the TV**. The TV follows your phone: next, back, play the
route and stop, with reactions on the phone too. Casting from the phone is not built yet.

## Test casting to the TV

This puts a test page with a clock on your TV, to prove that casting works before presenting is built
on it. Turn the TV on. In PowerShell, find this computer's home network address with `ipconfig` (the
"IPv4 Address" line), then run these with your own address:

```powershell
$env:PRESENT_BIND = "192.168.x.x"
docker compose run --rm --build --service-ports cast
```

The page should appear on the TV and stay for 10 minutes. The command says what happened, so copy
what it prints if you report a problem. Press Ctrl+C to stop sooner. If Windows asks whether Docker
may accept connections, allow it on private networks. If more than one Cast device answers, the
command lists each by address and name and casts to none. Run the command it prints, with the address
of the TV. If it cannot find the TV, look up the TV's address in its network settings and set
`$env:TV_ADDRESS = "192.168.x.y"` first.

With several Cast devices you can name one instead of giving its address, so switching between them
needs no looking up: add `-e TV_NAME="part of its name"` to the command.

The page is on your home network only while the command runs.

### 4K video test

A cast web page is drawn at 1080p at most. This test casts a still picture as video, to find out
whether the TV can show 4K that way. It takes the same settings, and stays for 10 minutes:

```powershell
docker compose run --rm --build --service-ports -e TV_NAME="Shield" cast4k
```

Walk up to the TV. Stripes in the first two boxes mean every 4K pixel is drawn, and three flat grey
boxes mean it is not. A device that cannot play 4K gets a 1080p copy, and the command says so.

### Moving between 4K screens

This test casts four 4K screens and lets you move between them from your phone, two ways, to see
which feels right before presenting in 4K is built:

```powershell
docker compose run --rm --build --service-ports -e TV_NAME="shield" cast4k-switch
```

Scan the code it prints with your phone, on the same Wi-Fi. Press Next and Back, then switch to the
other way. The command prints how long each move took. Press Ctrl+C when you are done.

## How changes are checked

Run `bash ci/run.sh` before opening a pull request. It needs git, bash, Python 3 and Docker.

A pull request is merged only when CI passes and the Claude review has not failed. A review shown as
`Skipped` did not run. The rules are in [ci/SPEC.md](ci/SPEC.md).
