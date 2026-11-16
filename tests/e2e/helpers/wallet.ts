import { createHash } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import type { Page } from '@playwright/test';

// Stub only the installed extension's message bridge. Real app code requests
// and verifies a real server challenge; the ephemeral signing key stays in Node.
export async function installWallet(page: Page, key: Keypair, rejectFirst = false) {
  let declined = false;
  await page.exposeBinding('walletTestReply', async (_source, message: { type: string; blob?: string }) => {
    if (message.type === 'SUBMIT_BLOB') {
      if (rejectFirst && !declined) { declined = true; return { apiError: { code: -4, message: 'The user rejected this request.' } }; }
      if (typeof message.blob !== 'string') throw new Error('Missing signing message');
      return { signedBlob: Buffer.from(key.sign(createHash('sha256').update(`Stellar Signed Message:\n${message.blob}`).digest())).toString('base64'), signerAddress: key.publicKey() };
    }
    return { isConnected: true, isAllowed: true, publicKey: key.publicKey() };
  });
  await page.addInitScript(() => {
    window.addEventListener('message', async (event) => {
      if (event.source !== window || event.data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
      const bridge = window as unknown as { walletTestReply: (message: { type: string; blob?: string }) => Promise<Record<string, unknown>> };
      const reply = await bridge.walletTestReply(event.data);
      window.postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: event.data.messageId, ...reply }, window.location.origin);
    });
  });
  return { switchTo(next: Keypair) { key = next; } };
}
