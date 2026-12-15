'use client';

import React from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import type { StellarWallet } from '@/lib/stellar/wallets';

interface Props extends Pick<ButtonProps, 'variant' | 'size'> {
  // The wallets this browser has (useWalletLink); Varial is always one of them.
  wallets: StellarWallet[];
  isLinking: boolean;
  onChoose: (wallet: StellarWallet) => void;
}

// Connects a wallet to the signed-in account: one button, or one per wallet when the browser has several.
export function WalletLinkButtons({ wallets, isLinking, onChoose, variant, size }: Props) {
  const several = wallets.length > 1;
  return wallets.map((name) => (
    <Button key={name} type="button" variant={variant} size={size} disabled={isLinking} aria-busy={isLinking || undefined} onClick={() => onChoose(name)}>
      {several ? `Connect with ${name}` : isLinking ? 'Connecting...' : 'Connect wallet'}
    </Button>
  ));
}
