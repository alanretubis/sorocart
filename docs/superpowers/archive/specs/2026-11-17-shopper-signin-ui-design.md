# Shopper sign-in controls: design (small change)

Status: approved by the owner on 2026-11-17 and built on `feature/shopper-signin-ui`. Applies to the shopper controls at the top of every live store page, and the sign-in prompts on the checkout and order pages. Behaviour of sign-in itself is unchanged; see [shopper authentication](../../../shopper-authentication.md).

## Why

The shopper's "Sign in with Google" was a small plain outline button that was easy to miss, gave no reason to sign in, did nothing visible while Google was loading, and showed errors as small text. The owner asked to improve it, then also the Cart and Sign out buttons.

## Decisions

- **Google button** (shared `GoogleSignInButton`): Google's four-colour "G" (decorative), the text "Sign in with Google" as its name, fixed light colours so it passes contrast on every store theme, full width on phones. While the redirect is under way it shows a spinner and "Redirecting to Google…", is disabled and `aria-busy`, so it cannot be pressed twice. Used in the store header, the checkout prompt and the order page prompt.
- **Reason line** while signed out: "Sign in to check out and track your order." The checkout prompt adds "We use your Google account so your cart follows you to any device."
- **Signed in:** a round initial avatar (decorative) plus "Signed in as {name}" (truncated, plain text), and a visible **Sign out** button rather than a hidden menu.
- **Sign out:** an icon, a "Signing out…" busy state, and its own error ("Couldn't sign you out. Please try again.") with no sign-in retry; the Sign out button stays available.
- **Cart:** an icon, the label "Cart" and the count as a badge when the cart is not empty. The accessible name stays "Cart (n)" (the badge is hidden from assistive technology and the count is read as a visually hidden "(n)").
- **Errors:** sign-in errors appear in an alert with a **Try again** button that restarts sign-in.
- All three header controls share one height and the same fixed light style.

## Approaches considered

An account menu (chip opening a menu with email and Sign out) was considered and not chosen: a visible Sign out is simpler on phones and matches how few actions there are. Restyling only (no busy states) was rejected because a silent wait on the redirect was part of the problem.

## Not changed

No server, database or dependency changes; button names used by existing tests ("Sign in with Google", "Sign out", "Cart (n)", "Signed in as …") are unchanged.
