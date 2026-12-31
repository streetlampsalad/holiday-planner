# 0012 Cost estimates

Status: Approved

Not built yet: EST-1, EST-2, EST-3, EST-4, EST-5, EST-6, EST-7

## Goal

A budget that is filled in from the start. Wherever no price has been typed, there is a rough figure,
marked as an estimate, that the user can replace. Daily costs belong to a place and to how the
travellers will live there, and are quick to turn up or down.

On 31 December 2026 the owner asked for this as a feature, which approves this spec as work to do. The
rules marked proposed are suggestions the owner can change.

## Who estimates what

The app holds no AI key ([AI-8](0007-assistant.md)). It works out simple estimates itself, from public
figures bundled with it, at once and with no internet. The assistant replaces them with researched
ones when asked in a conversation.

| Cost | The app by itself | The assistant ([AI-12](0007-assistant.md)) |
| --- | --- | --- |
| Food, local transport, shopping each day | By country, and by city in the USA | A figure for that place |
| Stays | A rough rate by country, and by city in the USA | A rate for that place and the dates |
| Travel | By distance and mode, once a leg has a way of travelling | A researched fare |
| Activities | None: no free data was found | A price for each one worth counting |

## Terms

| Term | Meaning |
| --- | --- |
| **Daily spend** | Food, local transport, shopping and small extras, per person per night. Not stays or priced activities |
| **Living style** | How the travellers will live at a stop (EST-2) |
| **App estimate** | An `estimate` ([DATA-10](0002-data-and-calculations.md)) the app made. It is recorded as made by the app |

## Requirements

### EST-1 A daily spend for each stop [Decided]

Each stop can have its own daily spend. A stop without one uses the version's daily spend
([PLAN-9](0003-planning.md)). It is part of the version, uses the trip's default split, and counts
nights at that stop only.

- **Accept:** on Europe version 2, a daily spend of 200 at Rhodes gives daily spend 9200.00 and total
  35033.31.
- **Accept:** it survives saving, moving the stop, export and import, and a plan without any gives the
  same export as before.
- **Accept:** a negative amount is refused.

### EST-2 How we'll live there [Decided]

A stop can be given a living style. Choosing one sets its daily spend to the app's estimate for that
style, replacing whatever was there, because choosing it asks for that.

| Style | Shown as | Meals counted | Extras counted |
| --- | --- | --- | --- |
| `one_meal` | One meal out | Dinner out, breakfast and lunch self-made: 58% of eating out | Yes |
| `eat_out` | Eating out | All three | Yes |
| `splurge` | Splurge | All three, at the top official rate | Yes, at the top rate |
| `all_inclusive` | All inclusive | None | Yes |

The amount can also be turned up or down in steps of 10, or typed. Either makes it the user's own
figure, which keeps the style as a label. A stop with no style chosen is estimated as `one_meal`.

The 58% is dinner's 44% share of a day's meals in the US government's breakdown, plus a quarter of the
restaurant price for the other two meals. The quarter is an assumption.

- **Accept:** the places in [cost-estimates.json](fixtures/cost-estimates.json) give the daily spend
  for each style in [cost-estimates.expected.json](fixtures/cost-estimates.expected.json).
- **Accept:** turning an estimate of 150 up one step gives a typed 160 and removes its mark.
- **Accept:** with a stop open in the plan, a style, a step up and a step down each take one press.

### EST-3 Blank figures are estimated [Decided]

When a stop, way of travelling or ticket is added without a figure, the app fills in its estimate for
the stop's daily spend and nightly rate, or the price. It does not fill in a daily spend where the
version already has one. It applies whoever adds it.

One action, "Estimate what's missing", does the same for every blank price in a draft, such as an
older plan. It changes no figure that is there, and undoes as one step. Where the app cannot make an
estimate, such as for a leg with no way of travelling, the figure stays missing
([DATA-7](0002-data-and-calculations.md)). Activities stay blank. The user can also clear a figure,
which stays blank until asked for.

- **Accept:** a new trip from Melbourne with Krakow added has a daily spend and nightly rate, both
  marked as estimates.
- **Accept:** on the US and Canada trip, estimating what's missing leaves no stop without a nightly
  rate and changes no typed figure, and one undo restores the draft.
- **Accept:** it all works with the network disabled.

### EST-4 A typed figure is fixed [Decided]

An app estimate never replaces a figure that was typed or that the assistant gave, except when the
user picks a living style. Changing a stop's place works out its app estimates again and leaves other
figures alone. Setting the version's daily spend removes the app's estimates from stops where no style
was chosen, so the user's figure applies there. For the assistant, a typed daily spend at a stop is
protected as in [AI-12](0007-assistant.md), also against a style.

- **Accept:** type a nightly rate at a stop, then change its place and estimate what's missing: the
  rate is unchanged and still typed.
- **Accept:** with an app estimate at each stop and Rhodes set to `splurge`, setting the version's
  daily spend to 150 gives 150 everywhere but Rhodes.
- **Accept:** a saved version's figures never change when the bundled figures do.

### EST-5 Every estimate says what it is based on [Decided]

An app estimate is shown with `~` and says, in a sentence with its source and date, how it was worked
out, and when it is weakly based. Totals count estimates as in
[DATA-10](0002-data-and-calculations.md).

- **Accept:** the daily spend for Krakow names the Australian Taxation Office rates, the country, the
  living style and the year. The nightly rate there says it is scaled from meal rates.
- **Accept:** the basis is in what the assistant reads and in the export.

### EST-6 How the app works it out [Proposed]

Daily spend is meals × the style's share + extras, rounded to the nearest 5. Rates are the Australian
Taxation Office's reasonable travel amounts for 2026-27 (TD 2026/4), in AUD per day. Each country is in
a cost group. One the list leaves out is in group 3, as the determination says.

| Cost group | 1 | 2 | 3 | 4 | 5 | 6 | Australia |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Meals | 75 | 110 | 150 | 195 | 235 | 280 | 145 |
| Extras | 25 | 30 | 35 | 35 | 40 | 45 | 25 |
| Top meals | 120 | 180 | 230 | 290 | 365 | 415 | 145 |
| Top extras | 30 | 40 | 45 | 50 | 60 | 60 | 25 |

In the USA outside Alaska and Hawaii, meals are also multiplied by the city's daily rate over 92, the
highest, from the General Services Administration's 2027 tables. A place within 60 km of a listed city
uses it; others use the standard rate of 68.

| Other estimate | Rule |
| --- | --- |
| Nightly rate | Meals × 1.6, for each room of two people, rounded to 10. In the USA outside Alaska and Hawaii, the city's average hotel rate + 15% tax, in USD |
| Flight | 250 + 0.055 per km, each way, economy with a bag |
| Train | 20 + 0.10 per km |
| Bus | 10 + 0.07 per km |
| Car | 0.15 per km, without hire |
| Boat | 40 + 0.20 per km |
| Ticket | The flight rule for each leg it covers |

Travel is per person, straight-line between the two places of each segment, added up and rounded to
10.

An estimate stays in the currency of its source: USD for hotels in the USA, AUD for everything else. It
is converted to the trip's currency in the same way as any other price in another currency.

Checked against the past Europe trip: the 29 nights come to 4,825 per person where the plan had 4,350,
and stays to 10,320 where it had 10,500. Single stays miss by up to half. The flight rule falls inside
published economy ranges from Australia to London, Los Angeles and New York.

- **Accept:** the places and journeys in [cost-estimates.json](fixtures/cost-estimates.json) give the
  figures in [cost-estimates.expected.json](fixtures/cost-estimates.expected.json).

### EST-7 The assistant improves them [Decided]

Reading a plan shows the assistant which figures are app estimates, so that when asked to fill in or
improve the budget it knows what to research first. An app estimate is not a missing figure. Its figures replace app estimates and follow
[AI-12](0007-assistant.md).

- **Accept:** a scripted connection reads an app estimate as made by the app, replaces it, and the
  figure is then the assistant's.
- **Accept:** the connection's instructions say to treat app estimates as placeholders, to research
  stays and long flights first, and to set a living style from what the user says.

## Screens

Each stop in the plan grid shows its daily spend on the line under its name. Opening the stop shows what
it is based on, the styles and the steps up and down. Those are not on every row, so that the whole
route still fits on the screen ([UX-4](0010-look-and-feel.md)). The totals show how many figures are
estimates and offer "Estimate what's missing" when some are missing. Elements come from the
[design system](../design-system/README.md).

## Not included

Estimates for activities without a conversation, prices by season or date, cabins other than economy,
car hire, live prices, and separate budgets for food and shopping. Durations are not estimated by the
app. Estimates that use AI without a conversation would need an AI key in the app.
