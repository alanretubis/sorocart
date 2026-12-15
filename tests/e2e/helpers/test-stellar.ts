import { Keypair } from '@stellar/stellar-sdk';

/** Where the fake Horizon listens (started by playwright.config.ts). */
export const FAKE_HORIZON_URL = 'http://localhost:3102';

/** A valid public key the browser tests configure as the USDC issuer (derived from a fixed seed, so it never changes). */
export const TEST_USDC_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
/** A different valid key, for "wrong issuer" cases. */
export const OTHER_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
/** The address that receives plan payments in the browser tests. */
export const TEST_BILLING_ADDRESS = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 11)).publicKey();
