# Gaian KYC sandbox pilot

The pilot covers a shopper attempting to pay a Philippine QR in PHP. Gaian ties KYC to the identity making a payment. The Philippines allows users to decode a QR before registering. The quote and order flow requires a registered payer and Gaian checks KYC and market eligibility. [Supported markets and requirements](https://developer.gaian.network/v2/supported-countries)

1. Use a Gaian sandbox tenant and a server-side API key and signing secret. Enable the Philippine corridor for the tenant and obtain a sandbox test identity and PHP QR from Gaian. Verify tenant and corridor access before modifying SoroCart’s checkout. [Sandbox and authentication](https://developer.gaian.network/v2/introduction)
2. Register the sandbox payer and keep the returned Gaian user ID associated with the test shopper. Generate a hosted verification link and let the payer complete verification on the provider’s site. Keep documents and identity evidence with the provider. [Create User](https://developer.gaian.network/v2/api-reference/users/register) · [Generate KYC Link](https://developer.gaian.network/v2/api-reference/kyc/generate-link)
3. Read Gaian’s authoritative KYC and Philippine market statuses after the user returns. Check verified and eligible, pending, rejected, and verified but ineligible scenarios supported by the sandbox. Store the provider reference and status only. Offer the Gaian QR payment method when both checks pass. [KYC and market status](https://developer.gaian.network/guides/kyc-status)

Sandbox credentials and a test fixture for the Philippine corridor are required to execute the pilot. The existing direct Stellar checkout can be tested independently.
