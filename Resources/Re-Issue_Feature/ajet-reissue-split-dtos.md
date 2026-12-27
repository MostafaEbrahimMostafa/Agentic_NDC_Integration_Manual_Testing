# AJet reissue: DTO changes for changing some of the passengers (split)

Status: **revision 3, final, and implemented** (see [AJet reissue](ajet-reissue.md)). This revision applies the second review of 2026-11-29.

[Documentation home](../README.md)

## Why the contract changes

AJet ignores `PaxRefID` in `doReissuePreview`. Every passenger on the order is quoted and re-issued. To change only some passengers, they must first be moved to their own PNR with `doSplit`, which Exchange does right before the commit. This was proven on staging: UC-06 split 42NG4J to 42NG4R, and UC-26 split 2 of 3 passengers.

## Summary of changes

All new fields are optional, so suppliers and callers that don't use them see no change.

| Model | Change | Type | Meaning |
|---|---|---|---|
| `CI_ReissueEligibilityResponse` | new `IsSplitSupported` | `bool` | True when the supplier can reissue some of the passengers by splitting them to a new PNR. True for AJet, false for every other supplier (the default) |
| `CI_ReissueReshopRequest.Passengers` | item type `SearchPassengerType` → `ReissuePassengerType` (derives from it), adding `PaxIds` | `List<string>?` | Ids of the passengers of this type to change, from Retrieve (`PassengersList` keys, the same ids as `RefundTarget.PaxId`). When given, `Count` must equal the number of ids |
| `CI_ReissueExchangeResponse` | new `OriginalPnr` | `string?` | The PNR the passengers were split from. Null when there was no split. The existing `PNR` field holds the exchanged PNR, which is the new PNR after a split |

These are **not** changed:
- The Reshop response is unchanged.
- The Reprice response doesn't return any PNR.
- There is no `AllowSplit` setting.

### What the passenger fields mean

| `Passengers` | `PaxIds` | Meaning |
|---|---|---|
| type + count | none | All passengers. The counts must equal the booking's, as today |
| type + count | listed, covering every passenger | All passengers, no split |
| type + count | listed, covering some passengers | **Split reissue.** Rejected with 409 when the supplier has `IsSplitSupported = false` |

`Passengers` is still required, as today (the base `CiReissueReshopRequestValidator` is unchanged). To reissue every passenger, send the types and counts without ids.

## When the split happens

**At Exchange, right before the commit. Never at Reshop or Reprice.** Reprice never changes the old PNR.

- Reshop stays read-only. It runs AirShopping for the selected passengers' types and counts only.
- Reprice quotes on the parent PNR and changes nothing at AJet. AJet quotes every passenger of the PNR it is asked about, each as its own item, so the quote is built from the selected passengers' items only: amount due, penalty, price details and payment time limit are theirs. A preview on the 3-passenger parent PNR 42ZBMZ with an offer searched for 1 ADT quoted three items of 109.10 each; the selected passenger's item is the quote.
- Exchange checks that the old segments are still live and the selected passengers are still on the parent, previews again on the parent (selected passengers only) and compares the price with the one the caller saw, takes the lock, and only then calls `doSplit`. A price change therefore never splits. After the split it retrieves the new PNR, previews on it (all its passengers, which are the selected ones) and compares the price again, then commits on the new PNR once.
- Exchange is the first response that names the new PNR (`PNR` and `OriginalPnr`). Every error raised after the split names the new PNR in its message, because the caller has no other way to learn it.

Rules:
- Each id must be a passenger of the order, of the type given. Otherwise 409.
- An infant travels with its adult. If an infant is selected, its adult must be selected too, and the reverse. Otherwise 409.
- Abandoning the flow at any step before the exchange changes nothing at AJet. The passengers stay on the parent PNR.
- If the split itself fails, nothing changed and the supplier error is returned as it is. If the price changed after the split, Exchange answers 409 with "The passengers were moved to PNR {new}, but the price changed to {amount} {currency}. Run the reissue reshop again on PNR {new}." and sends no commit; the caller continues on the new PNR.
- The same offer cannot split twice: the exchange takes the per-PNR lock on the parent before the split, and in Cache mode the offer is tombstoned. A second exchange of the same offer finds the passengers gone from the parent (409) or the lock held (409).

## Examples

The values come from staging run UC-06: parent PNR 42NG4J with two ADT passengers. The second passenger (`ADTPax-138801954`) moves to 2026-12-12 and lands on the new PNR 42NG4R.

### 1. Eligibility response

```json
{ "isChangeable": true, "isSplitSupported": true }
```

### 2. Reshop request: split reissue

```json
{
  "supplier": "AJet",
  "credentialsSelector": "EGY",
  "pnr": "42NG4J",
  "searchCriteria": [
    { "origin": "CAI", "destination": "SAW", "date": "2026-12-12T00:00:00" }
  ],
  "passengers": [
    { "passengerTypeCode": "ADT", "count": 1, "paxIds": [ "ADTPax-138801954" ] }
  ]
}
```

### 2b. Reshop request: all passengers (as today)

Send the passenger types and counts without ids:

```json
{
  "supplier": "AJet",
  "credentialsSelector": "EGY",
  "pnr": "42NG4J",
  "searchCriteria": [ { "origin": "CAI", "destination": "SAW", "date": "2026-12-12T00:00:00" } ],
  "passengers": [ { "passengerTypeCode": "ADT", "count": 2 } ]
}
```

### 3. Reshop response (unchanged, abridged)

```json
{
  "responseId": "c0a8f4e2-1f3b-4c5e-9a77-0d2b6c1e9f10",
  "supplier": "AJet",
  "offers": [
    { "offerId": "5b1d0c9e-…", "isRepriceRequired": true, "…": "as today" }
  ],
  "journeys": { "…": "…" },
  "flightSegments": { "…": "…" }
}
```

### 4. Reprice request and response (unchanged)

```json
{ "supplier": "AJet", "credentialsSelector": "EGY", "responseId": "c0a8f4e2-…", "selectedOfferId": "5b1d0c9e-…" }
```

```json
{
  "responseId": "7e44b1aa-…",
  "supplier": "AJet",
  "selectedOffer": {
    "offerId": "5b1d0c9e-…",
    "modifyPrice": {
      "totalPayable": { "amount": 110.20, "currency": "USD" },
      "penalty": { "amount": 48.00, "currency": "USD" },
      "…": "breakdown for ADT x1 only"
    }
  }
}
```

### 5. Exchange request (unchanged) and response (abridged)

```json
{ "supplier": "AJet", "credentialsSelector": "EGY", "responseId": "7e44b1aa-…", "selectedOfferId": "5b1d0c9e-…" }
```

```json
{
  "supplier": "AJet",
  "pnr": "42NG4R",
  "originalPnr": "42NG4J",
  "tickets": { "ADTPax-138801954": { "ticketNumber": "2042452520651", "…": "…" } },
  "selectedOffer": { "modifyPrice": { "totalPayable": { "amount": 110.20, "currency": "USD" } } },
  "…": "journeys, segments and passengers of the new PNR only"
}
```

Without a split, `pnr` is the original PNR and `originalPnr` is null. The parent PNR 42NG4J keeps the other passenger on the original flight.

