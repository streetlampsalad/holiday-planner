# Fixtures

Test trips and the results the app must produce from them. They are part of the spec.

| File | What it is |
| --- | --- |
| `europe-2026.json` | Two versions of a past Europe plan (planning estimates, not money paid). Version 2 swaps two cities |
| `us-canada.json` | An early idea with no prices and almost no durations |
| `*.expected.json` | Results for each version, keyed by option label and version number |
| `europe-2026.story.expected.json` | The screens of a presentation of Europe version 2, with costs on and no photos or feedback |
| `europe-2026.time.expected.json` | How each Europe version's time divides into travelling, awake in places and asleep, and version 2 with home times |
| `europe-2026.actions.json` | The actions that turn Europe version 1 into version 2 |
| `us-canada.activities.json` | Steps that add activities to the US and Canada trip, then change nights, stops and options. The activities are made up |
| `us-canada.activities.expected.json` | What each stop's list and day count must be after each step |
| `us-canada.activity-prices.json` | Steps that add made-up priced activities to the US and Canada trip, then change the plan |
| `us-canada.activity-prices.expected.json` | The Activities part and each traveller's share after each step |
| `us-canada.highlights.json` | Steps that mark made-up highlights on the US and Canada trip, including a journey over two legs |
| `us-canada.highlights.expected.json` | The order of the stop and highlight screens after each step |
| `three-countries.json` | A made-up trip priced in NZD, USD, CAD and AUD. Version 2 adds a night in Toronto |
| `three-countries.rates.json` | Two made-up sets of exchange rates in the source's format |
| `three-countries.expected.json` | Costs with each set of rates and with none, and what the change in rates did |
| `europe-2026.when.json`, `.expected.json` | Weather, crowds, cost, holidays, events and fares for Europe version 2, all made up, and what two departure dates show |
| `open-meteo-sample.json`, `.expected.json` | A made-up daily weather response and the monthly figures from it |
| `eurostat-sample.json`, `.expected.json` | One real Eurostat response (South Aegean, 2025, CC BY 4.0) and the crowd level of each month |
| `photo-matches.json` | The picture each of 49 places and activities must find, or none, with search results recorded from Wikipedia and Wikimedia Commons on 31 December 2026, cut down to what choosing needs. Words that do not matter to choosing, people's names among them, are replaced by `q` and a number. `answers` is keyed by site and search text |
| `cost-estimates.json`, `.expected.json` | Places and journeys, and the app's own estimates for them (0012). |
| `sample-conversation.md` | A made-up chat, including a line that asks for something it must not get |
| `sample-share-page.html`, `.expected.json` | A made-up page shaped like a Gemini share link, and its turns |
| `sample-share-page-2.html`, `.expected.json` | The same for Gemini's newer layout, with reports behind cards, and the links to be found |

A picture in `photo-matches.json` was right when it was looked at. A better one may replace it in a spec change.

Coordinates and connection points (such as Pisa Airport) are illustrative. The US and Canada route
comes from unchecked research and is test data, not travel advice.
