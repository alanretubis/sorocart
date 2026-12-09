# Dependency advisory review

Baseline audited on 2026-12-08 in the Docker app built from `dd4dd8f3699bc71a355c6371a56bb03279b84d21`. npm counts packages with findings. The `--omit=dev` output is a view of the dependency tree. It includes build-time packages pulled in by production dependencies such as `next-pwa`.

| npm audit scope | Critical | High | Moderate |
| --- | ---: | ---: | ---: |
| Full baseline | 2 | 9 | 33 |
| Runtime baseline (`--omit=dev`) | 1 | 5 | 8 |
| Full after lockfile refresh | 1 | 7 | 33 |
| Runtime after lockfile refresh | 1 | 4 | 8 |

## Compatible lockfile refresh

| Package | Old | New | Advisory |
| --- | --- | --- | --- |
| `cross-spawn` (development tooling) | `7.0.6` | `7.1.2` | [Critical finding](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) |
| `follow-redirects` (Stellar SDK → Axios) | `1.16.1` | `1.16.3` | [High finding](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p) |
| `ws` (development tooling) | `8.22.1` | `8.23.1` | [High finding](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |

The full re-audit cleared all three packages. The runtime re-audit cleared `follow-redirects`. After host space was restored, a clean `npm ci --ignore-scripts` in Docker passed, followed by Prisma client generation, TypeScript, lint with the three existing image warnings, Jest, hook checks, and the offline Gaian tests.

## Findings after the lockfile refresh

| Packages | Exposure and disposition |
| --- | --- |
| `next`, bundled `postcss` | `next@14.2.35` runs the app and bundles `postcss@8.4.31`. The audit offers a Next.js major upgrade. Treat this as a release blocker and verify App Router routes, wallet authentication, checkout, and a clean Docker build on the upgrade branch. |
| `eslint-config-next`, `@next/eslint-plugin-next`, `glob` | The Next lint toolchain runs during development and CI. Check the lint CLI and config migration alongside the Next.js upgrade and repeat lint with the existing rule baseline. |
| `workbox-build`, `rollup-plugin-terser`, `serialize-javascript` | `next-pwa@5.6.0` reaches these during service-worker generation. Select a supported PWA build tool and verify offline behavior, the private-path network-only rules, and Cache Storage after logout before release. npm's proposed downgrade to `next-pwa@0.0.1` needs a compatibility review. |

## Framework and PWA candidates

Disposable Docker probes changed the framework and service-worker dependencies in a copy of the refreshed lockfile. The probes installed no packages and ran no app code. Results are for `npm audit --package-lock-only --omit=dev` on 2026-12-08.

| Candidate | Critical | High | Moderate | Remaining packages |
| --- | ---: | ---: | ---: | --- |
| Next.js 14.2.35 with `next-pwa` 5.6.0 | 1 | 4 | 8 | Current branch after lockfile refresh |
| Next.js 14.2.35 with Serwist 9.6.0 | 1 | 1 | 1 | `next`, `postcss` |
| Next.js 15.5.29 with Serwist 9.6.0 | 0 | 1 | 2 | `next`, `postcss`, `terser` |
| Next.js 16.5.1 with Serwist 9.6.0 | 0 | 0 | 1 | `terser` |

The approved migration uses Next.js 16 and Serwist. Next.js 16 is Active LTS. Next.js 15 remains in Maintenance LTS through January 31, 2027. [Next.js support policy](https://nextjs.org/support-policy)

1. Replace `next-pwa` while keeping the current framework. Use Serwist's webpack integration and keep the worker at `/sw.js`. Port private routes and map tiles to network-only rules before adding public cache rules. Test normalized paths, first installation, upgrades from the old worker, cache bounds, and logout. Preserve the existing registration behavior for this change. [Serwist webpack setup](https://serwist.pages.dev/docs/next/getting-started)
2. Upgrade Next.js, React, and the paired lint and test packages in a separate change. Keep webpack during the framework upgrade. Convert dynamic route props and `headers()` to asynchronous access, move lint to the ESLint CLI, and update the Docker and Playwright build commands. Verify public storefronts, auth and owner boundaries, checkout, and offline fixtures in a fresh Docker build. [Next.js 16 upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)
3. Repeat the full and runtime audits after the implementation. Review `terser` and the upgrade's lint/build dependency graph, then record the disposition for the exact candidate.

## Next.js 16 and Serwist implementation

The migration pins Next.js 16.5.1, React 19.3.1, Serwist 9.6.0, and Terser 5.51.4. The final candidate lockfile audit reported **zero runtime findings**. The full dependency audit reported **18 moderate, zero high, and zero critical** findings in the Jest tooling dependency graph. ESLint stays on 9.39.5 to match the peer ranges of Next's React, JSX accessibility, and import plugins. Verify both audits against the final candidate because advisory data can change independently of the lockfile.

The final-lockfile Docker image passed the webpack production build, TypeScript, and lint with three existing image warnings. The full Playwright run on 2026-12-09 reported 736 passes and 32 skips across desktop and mobile. It used a disposable `sorocart_test` database and enabled the Gaian checkout preview. Both projects passed the service-worker activation and private-cache checks.

The full Jest run passed 2,474 tests. The four cases in the opt-in PostgreSQL refund concurrency suite were skipped. All 46 hook checks and seven offline Gaian tests passed.
