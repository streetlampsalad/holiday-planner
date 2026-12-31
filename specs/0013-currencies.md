# 0013 Currencies

Status: Approved

Not built yet: FX-1, FX-2, FX-3, FX-4, FX-5, FX-6, FX-7, FX-8, FX-9

## Goal

Keep every cost in the currency it is really priced in, and see the whole trip in one currency. A
trip through New Zealand, the United States and Canada holds prices in NZD, USD and CAD and shows its
total in AUD. The AUD figure is worked out from a current exchange rate each time it is shown. It
never replaces the price.

On 31 December 2026 the owner asked for this feature. That approves this spec, including what it marks
as proposed. The owner has not commented on FX-9, which is a suggestion that can be taken out again.

## Terms

| Term | Meaning |
| --- | --- |
| **Original price** | The amount and currency as entered. The source of truth |
| **Trip currency** | The one currency a trip's totals are shown in, AUD unless changed ([PLAN-2](0003-planning.md)) |
| **Current rate** | What 1 unit of a currency is worth in the trip currency, from the newest rates the app has |
| **Fixed rate** | A rate typed for one price, used instead of the current rate |

## Shape

Each price may have two fields beside it. `currency` is left out when it is the trip currency, except
on a cost item, which always has it. `rate_to_trip_currency` is present only for a fixed rate.

| Price | Currency and fixed rate |
| --- | --- |
| `price_per_person` of a leg, a shortlisted transport option and a ticket; `nightly_rate` of a stop; `amount` of a cost item; `price` of an activity | `currency`, `rate_to_trip_currency` on the same item |
| `daily_spend_per_person` of a version, and of a stop ([EST-1](0012-estimates.md)) | `daily_spend_currency`, `daily_spend_rate_to_trip_currency` |

A leg, ticket, stop, cost item or activity may also have `paid_total` (FX-9). A saved version may have `saved_rates` (FX-6): `{"date": "2026-12-30", "rates": {"USD": 1.53986}}`.

## Requirements

### FX-1 The original price stays [Decided]

Any price can be entered in any currency, by hand or by the assistant. What is stored is the amount and
currency as entered. Converting never changes them. They are kept through saving, iterations, options,
export and import. The trip currency is filled in when none is chosen.

Changing the trip currency, which is only possible before a version is saved
([DATA-8](0002-data-and-calculations.md)), keeps every price in the currency it was entered in. Fixed
rates, which were to the old currency, are dropped.

The currency and fixed rate are part of the figure: an assistant that changes either one changes the
figure, under [DATA-10](0002-data-and-calculations.md) and [AI-12](0007-assistant.md).

- **Accept:** each kind of price in the table above can be set in another currency by an action, and
  comes back with the same amount and currency after new rates arrive, a save, an export and an import.
- **Accept:** in a trip that has no saved version, changing the currency from AUD to USD leaves a price
  of 100 AUD as 100 AUD.

### FX-2 Everything adds up in the trip currency [Decided]

Totals, shares, differences and comparisons are in the trip currency, following
[DATA-5](0002-data-and-calculations.md). A price in another currency shows its original amount first,
with its currency code, and what it comes to in the trip currency beside it. A price in the trip
currency shows once.

A rate is worked out from the stored rates and rounded half-up to 6 significant digits. Each line is
price × quantity × rate, rounded to cents.

- **Accept:** [three-countries.json](fixtures/three-countries.json) with the first rates in
  [three-countries.rates.json](fixtures/three-countries.rates.json) gives the costs and shares in
  [three-countries.expected.json](fixtures/three-countries.expected.json).
- **Accept:** a ticket priced at 500 USD shows both 500 USD and its AUD amount on the plan.

### FX-3 Where rates come from [Proposed]

Rates come from [Frankfurter](https://frankfurter.dev), which blends the reference rates of central
banks. It needs no account or key, has no monthly limit, allows any use and asks for no credit
(checked 31 December 2026). The app asks for all currencies at once, so the request says nothing about
any trip.

The app asks when it starts, and again when it is in use and its last answer is more than 6 hours old.
Banks publish at most a few times a day, mostly on working days, so asking more often gains nothing.
The rates are kept in the app's data volume, separate from the trips, with the date the source gives
them. Screens that are open update when new rates arrive.

A total that includes a converted price says the date of the rates it uses.

- **Accept:** a saved answer in the source's format is stored, and the totals area shows its date.
- **Accept:** an answer that is malformed, or has a rate that is not above zero, is ignored and the
  rates already stored stay.
- **Accept:** the request holds only the base currency.

### FX-4 Offline, and currencies with no rate [Proposed]

With no connection the app uses the last rates it stored and shows their date as usual. It tries again
later without being asked. Rates more than 7 days old are pointed out. Nothing waits for the network:
every screen opens with the rates at hand.

A price whose currency has no rate is never counted as zero silently. Its original amount shows, and
the totals it belongs to are marked incomplete with the number of prices not converted.

- **Accept:** with the source unreachable, a restarted app gives the same totals as before with the
  same date.
- **Accept:** with no rates stored, the three countries trip counts its prices not converted, as in the
  expected file, and marks the total incomplete.
- **Accept:** rates dated 8 days ago are marked as old, and rates dated 7 days ago are not.

### FX-5 A change in rates is not a change in the plan [Proposed]

Versions that are shown together are always converted with the same current rates, however long ago
each was saved. So a difference between two columns in compare, or between a draft and its saved
version, comes only from the plans.

- **Accept:** in the three countries trip, versions 1 and 2 differ by the amount in the expected file
  for each set of rates, which is only the extra night in Toronto.
- **Accept:** new rates arriving leave the difference between an unchanged draft and its saved version
  at 0.00.

### FX-6 See what exchange rates did [Decided]

Saving a version records the current rates of the currencies it uses, with their date. When its
total at current rates differs from its total at those rates, the version says by how much it is now
dearer or cheaper because of exchange rates, and since what date. The plan itself has not changed
([DATA-8](0002-data-and-calculations.md)). A version with no foreign prices, or saved before this
feature, says nothing.

- **Accept:** version 1 of the three countries trip, saved with the first rates, shows the change in
  the expected file once the second rates arrive.
- **Accept:** the recorded rates survive export and import.

### FX-7 Fix a rate [Proposed]

A price in another currency can be given a fixed rate, for example for money already exchanged. It is
used in place of the current rate until it is removed, and the price is marked as having one. The
assistant fixes a rate only when asked to.

- **Accept:** a cost with a fixed rate comes to the same amount under both sets of rates. Removing the
  fixed rate makes it follow the current one.

### FX-8 Costs entered before this [Proposed]

Trips and exported files from before this feature open unchanged. A price without a currency is in the
trip currency. A cost item or activity in another currency has a typed rate, which stays as a fixed
rate, so no total moves. It can be switched to the current rate.

- **Accept:** both versions of the Europe trip give their expected totals whatever the current rates.

### FX-9 What was really paid [Proposed]

A suggestion the owner has not commented on. Once something is paid, the exact amount in the trip
currency is known, and includes what the bank or card charged. It can be recorded on a transport leg,
ticket, stay, cost item or activity as `paid_total`: one amount in the trip currency for the whole line
and all travellers. The totals then use it in place of the converted price, and the split still
applies. The original price stays and shows beside it. The amount no longer moves with exchange rates,
nights or travellers. Recording it is optional, and it can be removed.

It belongs to the plan, not to the shortlist, so choosing another way to travel a leg drops it. An
amount the assistant records follows [DATA-10](0002-data-and-calculations.md).

- **Accept:** 790 recorded as paid on the 500 USD Disneyland activity counts as 790.00 under both sets
  of rates, and the activity still shows 500 USD.
- **Accept:** a paid stay counts the same after its nights change.
- **Accept:** removing it brings back the converted price.

## Not included

Bank and card fees, rates on past dates, forecasts, alerts when a rate moves, and totals in two
currencies at once.
