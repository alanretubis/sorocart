// Whether owners and shoppers may sign in with an emailed code. NEXT_PUBLIC_EMAIL_SIGN_IN=off hides it while the
// sender has no verified domain: Resend then delivers only to its own account's address, which is enough for the
// platform admin's sign-in, so that one ignores this setting. It is built into the browser code: a change needs a rebuild.
export const emailSignInOffered = (): boolean => process.env.NEXT_PUBLIC_EMAIL_SIGN_IN !== 'off';
