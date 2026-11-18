# Order issues and appeals — design

Status: approved (2026-11-19); plan `docs/superpowers/plans/2026-11-19-order-issues.md`. Phase 16 in `docs/git-strategy.md`: this design covers
`feature/order-issues` and `feature/owner-issue-inbox` together (neither is useful without the other).

## Intent

A signed-in shopper who has a problem with one of their orders (it never arrived, the wrong or a damaged item came,
a payment went wrong, they are owed a refund) can raise it **on that order** and talk it through with the store,
inside SoroCart. Two reasons, both from the owner:

- **Real problems need somewhere to go.** Today the shopper cannot reach the store from an order at all; orders
  already land in states that need a conversation ("Paid twice — contact the store", "Cancelled but paid. Refund the
  shopper", fulfilled but nothing arrived).
- **Trust.** A shopper buying from a small store they do not know should know before paying that problems can be
  raised and answered.

## What exists today (findings)

- The owner's Orders card shows the shopper's email and phone, so an owner can reach a shopper outside the app; the
  shopper has no way to reach the store from an order.
- The Contact block saves `ContactSubmission`s, but the owner only sees a count on the Dashboard — there is no screen
  to read them. Order issues are the app's first two-way conversation.
- There is no email or notification channel. Orders have no record of *when* they were fulfilled or cancelled
  (only `updatedAt`, which also moves on payments).

## Goals

- A shopper opens an issue on their own order, within the window, with a reason and a first message.
- The shopper and the store hold a conversation on the issue until it is closed.
- The owner proposes a resolution with an outcome; the shopper confirms it or reopens it.
- Both sides see when the other has written since they last looked.
- Every issue keeps the timestamps and outcome a future public track record would need.

## Non-goals (this design)

- Any **public** track record or store rating (kept possible, not built — owner's choice "C").
- Recording refunds (amount, Stellar refund transaction) — a later branch, `feature/issue-refund-record`. "Refunded"
  is only an outcome label here.
- Email or push notifications (`feature/issue-notifications`, later; no channel exists).
- Photos or file attachments (the app cannot store uploads). Text only.
- Making the Contact block's messages readable (worth a small follow-up; separate).
- SoroCart deciding between shopper and store. The store resolves its own issues; an outside appeal would belong with
  Phase 3's escrow.
- Changing the order itself: cancel, fulfil and refunds stay the owner's separate actions. An issue never changes the
  order's status or payment.

## Anti-goals

- Anyone other than the shopper who placed the order, and that store's owner, seeing an issue or its messages.
- Issue data served from the service-worker cache or any shared cache.
- A "resolved" that only means "the store said so" — the outcome must say whether the shopper confirmed it.
- A shopper being able to flood a store with issues or messages.

## Approaches (owner chose A)

- **A — issues as their own records on the order (chosen).** Two new tables (issue, message). The shopper's side
  lives on the order page; the owner's on the order's card in Orders, with a filter and a toolbar count. New-reply
  markers come from each side's last-read time; an open page checks for replies every 30 s. The 7-day auto-close
  happens when the issue is next read (like payments being recorded on read), so no scheduled job is needed.
- **B — a general messaging system** with issues as its first use. More reusable, but designs for uses nobody asked
  for, and the status/outcome rules do not fit a generic thread. Rejected for now.
- **C — extend the contact form** with an order number. Cheapest, but one-way: no replies, statuses or confirmation,
  and the owner cannot even read those messages today. Rejected.

## Decided with the owner

- **Visibility:** private to the order (shopper + owner). Data kept so a public record can be added later.
- **Shape:** a conversation; both sides can write until the issue is closed.
- **Closing:** the owner proposes a resolution with an outcome; the shopper confirms (**That fixed it**) or reopens
  (**Not fixed**); no answer for **7 days** closes it as *resolved, unconfirmed*; the shopper can withdraw it at any
  time.
- **Window:** an issue can be opened any time from placing the order until **15 days** after the order is fulfilled
  or cancelled. An order that is never fulfilled stays open to issues. The same for every store.

## Behaviour

### Statuses and outcomes

| Status | Meaning | Who moves it next |
|---|---|---|
| `OPEN` | Waiting on the conversation | Owner proposes → `PROPOSED`; shopper withdraws → `CLOSED/WITHDRAWN` |
| `PROPOSED` | Owner marked it resolved with an outcome | Shopper: That fixed it → `CLOSED/CONFIRMED`; Not fixed → `OPEN`; withdraw → `CLOSED/WITHDRAWN`; 7 days with no answer → `CLOSED/UNCONFIRMED` |
| `CLOSED` | Final, with `closeReason` `CONFIRMED`, `UNCONFIRMED` or `WITHDRAWN` | — |

- Outcomes the owner chooses when proposing: **Refunded**, **Replaced or re-sent**, **Explained, no change**,
  **Other**. The owner's proposal carries a message (required) explaining it.
- While `PROPOSED`, either side may still write; a shopper message does **not** reopen it (only **Not fixed** does),
  so a "thanks!" does not undo the proposal. But it does reach the owner (it counts as unread, below), and it
  **restarts the 7-day clock** from that message, so a shopper who objects in words is never auto-closed over it.
  After writing during `PROPOSED`, the shopper sees the **That fixed it** / **Not fixed** choice again.
- A closed issue is read-only. Within the window the shopper may open a **new** issue on the same order; at most one
  non-closed issue per order at a time.
- The owner cannot close an issue without proposing; there is no owner "dismiss".

### Reasons (chosen by the shopper when opening)

**Didn't arrive** · **Wrong or damaged item** · **Payment problem** · **Refund** · **Something else**.

### Messages

- Plain text, 1–1,000 characters after trimming, shown as text (never markup), newest at the bottom.
- Each shows who wrote it — "You" / the shopper's name for the owner; "Store" / "You" for the owner — and when.
- The proposal and the shopper's confirmation/reopen/withdrawal appear in the conversation as short system lines
  ("The store marked this resolved: Refunded", "You said this fixed it", "Reopened: not fixed", "Closed
  automatically after 7 days", "You withdrew this issue").

### Window

- Open-able while the order is `PENDING`, or until 15 days after it became `FULFILLED` or `CANCELLED`.
- Needs a new `Order.statusChangedAt` (set when fulfilled or cancelled). Orders fulfilled or cancelled before this
  ships have none: use their `updatedAt` as the best available date (it can be later than the real change, if a
  payment arrived afterwards, so the window may run a little long for those old orders). No backfill.
- An already-open issue is never cut off by the window; the window only limits opening a new one.
- Outside the window the order page says "Problems with this order can no longer be raised here."

### Limits (abuse)

- One non-closed issue per order.
- A shopper may send at most **30 messages in any 24 hours** across all their issues in a store (opening counts as
  one; system lines do not), counted from the message rows. Over the limit: "You've sent a lot of messages today.
  Please try again tomorrow."
- The owner is not limited.

### New-reply markers (no notifications)

- Each issue stores the shopper's and the owner's last-read time; opening the issue (viewing the order page with the
  issue shown, or expanding it on the owner's card) marks it read for that side.
- **Unread, defined once** (one shared helper): for the **owner**, any message after `ownerLastReadAt` that the
  shopper wrote or that records a shopper action (reopen, withdraw, That fixed it), in an issue of any status; for the
  **shopper**, any message after `shopperLastReadAt` that the store wrote or that records a store action (the
  proposal). The automatic close is not unread for either side.
- **Shopper:** order page "New reply from the store"; My orders row "Issue · new reply"; a dot on **My orders** in
  the store header when any of their issues in this store has an unread store message or a proposal.
- **Owner:** an **Issues (n)** count next to **Orders** in the builder toolbar (n = issues with anything unread for
  the owner, as defined above, in `OPEN` or `PROPOSED`), and a "New message" marker on the order's card.
- Open pages check for new messages every 30 s while visible (and on focus); no other live updates.

### Auto-close

- A `PROPOSED` issue becomes `CLOSED/UNCONFIRMED` 7 days after the later of the proposal and the shopper's last
  message. It is saved the next time a person views it (the order page, the owner's card or list, My orders) — no
  scheduled job. The every-30-seconds checks and the toolbar count only compute it, without saving. The automatic
  close does not mark anything read.

### Where it shows

```
Order page (shopper)
┌ Problem with this order? ──────────────────────────────┐
│ [ Report a problem ]                                   │   (no issue yet, within the window)
└────────────────────────────────────────────────────────┘
┌ Problem: Didn't arrive · Open ─────────────────────────┐
│ You · 18 Nov    It's been a week and nothing came.     │
│ Store · 19 Nov  Sorry! The courier shows it held at…   │
│ [ Write a reply…                          ] [ Send ]   │
│                                  [ Withdraw issue ]    │
└────────────────────────────────────────────────────────┘
┌ The store marked this resolved: Re-sent ───────────────┐
│ [ That fixed it ]  [ Not fixed ]                       │
└────────────────────────────────────────────────────────┘
```

- **Order page:** the issue section sits after the Items/Delivery cards (payment stays first).
- **My orders:** a row shows "Issue open", "Issue · new reply", "Issue · awaiting your answer" (proposed) or nothing
  once closed.
- **Checkout:** one reassurance line in the order summary: "Problems with an order? You can raise them from your
  order page."
- **Owner Orders:** the order card gains an Issue section (reason, status, conversation, reply box, **Mark resolved**
  with the outcome select); the list gains an **Issues** filter (orders with a non-closed issue). The filter queries
  issues directly, so an order with a live issue appears even if it is older than the newest 200 orders the list
  normally shows; the toolbar count and the filter always agree.
- Names: the owner sees the shopper as the name given at checkout (`Order.name`); the shopper sees "Store".

## How (decided parts)

- **Schema (additive):** `OrderIssue` (order, store, account, reason, status, closeReason, outcome, openedAt,
  firstStoreReplyAt, proposedAt, closedAt, reopenCount, shopperLastReadAt, ownerLastReadAt) and `OrderIssueMessage`
  (issue, author SHOPPER | STORE | SYSTEM, body, createdAt). `Order.statusChangedAt` nullable. Applied with an
  explicitly authorized `prisma db push` per database, as for earlier features.
- **Shopper routes** (`/api/shopper/orders/{number}/issue…`): follow the existing shopper order routes —
  published store, shopper session for that store, the order must be the account's own (else 404), same origin for
  writes, `private, no-store`, network-only in the service worker.
- **Owner routes** (`/api/store/orders/{number}/issue…`, and the count for the toolbar): owner session and same
  origin for writes, scoped to the owner's store (another store's order → 404), `private, no-store`.
- State changes (open, propose, confirm, reopen, withdraw, auto-close) are conditional updates so two at once cannot
  both apply (same pattern as Mark fulfilled / Cancel). Opening an issue runs in a transaction that locks the order
  row first, then checks there is no non-closed issue, so two opens at once give one issue and one 409. No raw-SQL
  partial index.
- Shopper issue routes follow the order routes' rule that the store must be published: while a store is unpublished
  its shopper pages (and so its issues) are unavailable, as its order pages already are.
- `docs/git-strategy.md` Phase 16 is updated to match this design (reasons, statuses) in the same PR.
- Changing an order to fulfilled or cancelled sets `statusChangedAt` in the same update.

## Left to the builder

Exact routes and payload shapes, component structure, styling within Shadcn and the store theme (the issue section
follows the order page's sub-cards), the exact unread-count queries, and test structure. Tests: unit (status
transitions and every guard, window incl. the `updatedAt` fallback, limits, auto-close on read, privacy and scoping
of every route, markup as text) and browser (a shopper opens an issue, the owner replies and proposes, the shopper
confirms; Not fixed reopens; withdraw; another shopper and another owner see nothing; the window closes 15 days after
fulfilment; markers on both sides; axe in light and dark; phone-width overflow; never cached).

## Calls made in writing this up (for the owner to check)

1. A shopper's message while a resolution is proposed reaches the owner as unread and restarts the 7-day auto-close
   clock; the shopper is shown That fixed it / Not fixed again.
2. "Unread" is one rule for both sides (the other side's messages and actions; the automatic close is never unread).
3. The message limit is 30 per rolling 24 hours per shopper per store, counted from messages; system lines do not
   count.
4. The automatic close is saved only when a person views the issue; background checks compute it without saving.
5. The owner's Issues filter and count look at issues directly, not only the newest 200 orders.
6. Old fulfilled or cancelled orders use their last-updated time for the 15-day window; no backfill.
7. The owner sees the checkout name; the shopper sees "Store".
8. Issues follow the order pages' published-store rule (unavailable while the store is unpublished).
9. One open issue per order is enforced by locking the order row when opening, not a database index.
10. The roadmap's Phase 16 text is updated to this design in the same PR.

