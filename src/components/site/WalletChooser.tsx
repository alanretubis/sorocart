'use client';

import type { ReactElement } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import type { StellarWallet } from '@/lib/stellar/wallets';

export interface WalletChoice {
  name: StellarWallet;
  select: () => void;
}

export function WalletChooser({ wallets, purpose, children }: {
  wallets?: WalletChoice[];
  purpose: 'connect' | 'pay';
  children: ReactElement;
}) {
  if (!wallets || wallets.length < 2) return children;
  const paying = purpose === 'pay';
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-xl">
        <DialogHeader>
          <DialogTitle>{paying ? 'Pay with a Stellar wallet' : 'Connect a Stellar wallet'}</DialogTitle>
          <DialogDescription>{paying ? 'Choose a wallet to sign your Testnet payment.' : 'Choose a wallet to verify your store account.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {wallets.map(({ name, select }) => (
            <DialogClose asChild key={name}>
              <Button type="button" variant="outline" onClick={select}>{paying ? 'Pay' : 'Connect'} with {name}</Button>
            </DialogClose>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
