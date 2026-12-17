# Gaian KYC and local QR sandbox pilot

The app's own use of Gaian is described in [cashing out to a bank](cash-out.md). This page covers the earlier checks of markets and QR codes.

Start with the Philippines and run the same checks across every market with a USDC rate returned by Gaian’s sandbox [Exchange Rates endpoint](https://developer.gaian.network/v2/api-reference/payments/exchange-rate). Confirm each QR format with an approved test fixture and each payer’s eligibility through Market Access. A USDC rate is indicative. A successful Stellar quote verifies that the payer, QR, and settlement route work together.

## Local market and fixture coverage

The locales below are for formatting payment amounts and names in the pilot. Market selection comes from the QR and Gaian’s response. The matrix lists Gaian’s [documented markets](https://developer.gaian.network/v2/supported-countries). Named local QR standards and wallet variants are fixture candidates until the sandbox verifies them.

| Market | Currency | Locales to check | QR fixtures to request |
| --- | --- | --- | --- |
| Philippines | PHP | `en-PH`, `fil-PH` | QR Ph merchant and person-to-person variants emitted by GCash, Maya, and participating banks. [BSP QR Ph standard](https://www.bsp.gov.ph/Regulations/Issuances/2023/M-2023-005.pdf) |
| Vietnam | VND | `vi-VN` | VietQR. Gaian publishes one sandbox sample. [Gaian sandbox data](https://developer.gaian.network/v2/introduction#sandbox-test-data) |
| Brazil | BRL | `pt-BR` | Pix static and dynamic samples. [Gaian Parse QR examples](https://developer.gaian.network/v2/api-reference/payments/parse-qr#example) |
| Argentina | ARS | `es-AR` | Interoperable Transferencias 3.0 merchant QR. [BCRA](https://www.bcra.gob.ar/transferencias-3-0/) |
| Peru | PEN | `es-PE` | Yape and Plin as separate fixtures with explicit `network` values. [Gaian Peru network mapping](https://developer.gaian.network/v2/supported-countries#peru-payment-network) |
| Thailand | THB | `th-TH` | PromptPay merchant and person-to-person QR. [Bank Indonesia cross-border QR reference](https://www.bi.go.id/en/fungsi-utama/sistem-pembayaran/ritel/kanal-layanan/QRIS/QRIS-Antarnegara/default.aspx) |
| Indonesia | IDR | `id-ID` | QRIS static and dynamic merchant QR. [Bank Indonesia](https://www.bi.go.id/en/fungsi-utama/sistem-pembayaran/ritel/kanal-layanan/qris/default.aspx) |
| Colombia | COP | `es-CO` | Bre-B merchant and person-to-person QR. [Banco de la República](https://www.banrep.gov.co/es/bre-b/preguntas-frecuentes/como-puedo-hacer-pago-o-transferencia-con-bre-b) |

For each market, request fixed-amount and shopper-entered-amount codes, plus bank and e-wallet issuers where applicable. Include provider-specific variants when Gaian supplies a sandbox fixture. Evaluate newly available markets returned by the API the same way.

## Run the pilot

1. Configure `GAIAN_API_KEY` and `GAIAN_API_SECRET` in a private local environment for a Gaian sandbox tenant. Ask Gaian for test payer identities, enabled market routes, and test QR fixtures. [Gaian sandbox and authentication](https://developer.gaian.network/v2/introduction)
2. Run `npm run test:gaian:pilot` in the development or Playwright container to discover current sandbox markets and submit the public VietQR fixture. To add fixtures, run `npm run test:gaian:pilot -- /path/to/private-fixtures.json`. Supply a JSON array of objects with `label`, `country`, and `qrString`. A Peruvian fixture also needs `network` set to `YAPE` or `PLIN`. Use labels without personal details. The runner reports parsing results and fixture gaps across the markets. It prints whether a recipient name was present and keeps the name and account details out of the output.
3. Register sandbox payers and use Gaian’s hosted identity verification links. Use Gaian’s simulator or test identities for pending, rejected, verified with approved market access, and verified with an ineligible market. Keep identity documents with the verification provider. [Create User](https://developer.gaian.network/v2/api-reference/users/register) · [Generate KYC Link](https://developer.gaian.network/v2/api-reference/kyc/generate-link)
4. Set `GAIAN_TEST_USER_ID` to each test payer’s ID in turn and rerun the fixtures. The report includes the payer’s overall KYC status and each market’s eligibility status. Compare results with and without identity. Vietnam and the Philippines return beneficiary details without identity. Thailand can show the name printed in the QR. The other documented markets withhold the name until an identity is supplied. [Parse QR](https://developer.gaian.network/v2/api-reference/payments/parse-qr)
5. To check sandbox quotes, configure `GAIAN_TEST_STELLAR_ADDRESS` with the sandbox payer’s public Stellar address and add the intended fiat `amount` to each fixture. The runner requests a Stellar USDC quote only after both KYC and market access are approved, a rate is available, and the QR parses. The built-in VietQR sample includes a test amount. The runner checks the quote’s fiat amount, fiat currency, chain and settlement asset. It creates no orders or transfers. Check malformed payloads, country mismatch, missing market access, mismatched currency and fixed-amount disagreement. Confirm how unsupported formats and provider outages appear to shoppers. Record quote and settlement evidence separately from successful parsing. [Create Quote](https://developer.gaian.network/v2/api-reference/payments/quote) · [KYC and market status](https://developer.gaian.network/guides/kyc-status)

The runner supplies the country hint for markets listed in the Parse QR request schema and preserves the Peru network. It reports a failed validation for a mismatched country, a currency that disagrees with the USDC rate, or a positive QR amount that disagrees with the fixture amount. A failed registered parse or validation blocks the quote. Gaian’s Parse QR guide describes anonymous parsing for all supported markets, while its request schema lists an identity requirement for some. Compare the anonymous and registered report rows during sandbox verification. [Parse QR request schema](https://developer.gaian.network/v2/api-reference/payments/parse-qr)

Run `npm run test:gaian:offline` in the Playwright container to exercise the runner with mocked Gaian responses. The cases cover valid and mismatched QR data, country hints, Peru networks, pending market access, and a market without a USDC rate. This check needs no credentials, database, or app build.

## Philippines sandbox acceptance

Use a sandbox tenant with the Philippines route enabled, approved QR Ph fixtures, and test payers who can exercise each outcome. Gaian's public sandbox fixture is VietQR. Use it to check the runner before moving to the Philippine fixtures. [Gaian sandbox test data](https://developer.gaian.network/v2/introduction#sandbox-test-data)

| Sandbox case | Expected result |
| --- | --- |
| Merchant and person-to-person QR Ph fixtures | Parse returns `PH` and `PHP`. A fixed amount agrees with the fixture. |
| Hosted verification in progress or rejected | Gaian returns the corresponding identity or market status. The runner skips the quote. |
| Identity approved and Philippine market access pending, rejected, or unprovisioned | The runner reports the Philippine market status and skips the quote. |
| Identity and Philippine market access approved | The runner requests a Stellar USDC quote for the fixture amount and checks the returned fiat amount, `PHP`, `USDC`, and chain ID `148`. |
| Malformed QR, currency mismatch, or fixed-amount mismatch | The runner reports a failed parse or validation and skips the quote. |

Record the fixture label, identity status, Philippine market status, and parse and quote outcomes. Keep API keys, hosted verification URLs, QR payloads, and payer details out of the evidence. [Hosted KYC link](https://developer.gaian.network/v2/api-reference/kyc/generate-link) · [Market status](https://developer.gaian.network/guides/kyc-status) · [Quote contract](https://developer.gaian.network/v2/api-reference/payments/quote)

## Preview checkout without credentials

In the Playwright container with a disposable `sorocart_test` database, run:

```bash
E2E_GAIAN_QR_PREVIEW=1 npm run test:e2e -- tests/e2e/gaian-qr-preview.spec.ts
```

The signed-in checkout shows a **Local QR payment preview** for a non-empty cart. The demo simulates returning from hosted identity verification and distinguishes identity review from market approval. All QR selections and approval states in this preview are fixtures. The preview requests no Gaian quote, collects no identity documents and leaves order placement using the existing Stellar checkout. It requires an explicit flag, a loopback app URL and the test database.
