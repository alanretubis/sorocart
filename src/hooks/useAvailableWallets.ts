import { useEffect, useState } from 'react';
import { availableWallets, type StellarWallet } from '@/lib/stellar/wallets';

export function useAvailableWallets(): StellarWallet[] {
  const [wallets, setWallets] = useState<StellarWallet[]>(['Varial']);
  useEffect(() => {
    const detect = () => setWallets(availableWallets());
    detect();
    window.addEventListener('load', detect);
    window.addEventListener('focus', detect);
    return () => {
      window.removeEventListener('load', detect);
      window.removeEventListener('focus', detect);
    };
  }, []);
  return wallets;
}
