/** @jest-environment node */
import { explorerTxUrl } from '@/lib/stellar/explorer';

test('links a transaction on the Testnet explorer', () => {
  expect(explorerTxUrl('testnet', 'ab'.repeat(32))).toBe(`https://stellar.expert/explorer/testnet/tx/${'ab'.repeat(32)}`);
});

test('links a transaction on the public network explorer', () => {
  expect(explorerTxUrl('public', 'cd'.repeat(32))).toBe(`https://stellar.expert/explorer/public/tx/${'cd'.repeat(32)}`);
});
