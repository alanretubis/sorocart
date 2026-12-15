import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type OwnerSignInMethod = 'GOOGLE' | 'EMAIL' | 'WALLET';

// The signed-in owner account, as GET /api/auth/session gives it. `wallet` is null until one is linked.
export interface OwnerAccount {
  id: string;
  email: string | null;
  wallet: string | null;
  method: OwnerSignInMethod;
  // Whether Google is connected to the account.
  google: boolean;
}

interface AuthState {
  account: OwnerAccount | null;
  // The account's wallet (null without one): derived from `account`.
  publicKey: string | null;
  // Signed in to an account, with or without a wallet.
  isConnected: boolean;
  setAccount: (account: OwnerAccount | null) => void;
  // A wallet linked to the signed-in account.
  setWallet: (wallet: string) => void;
  disconnect: () => void;
}

const derived = (account: OwnerAccount | null) => ({ account, publicKey: account?.wallet ?? null, isConnected: account !== null });

const METHODS: readonly string[] = ['GOOGLE', 'EMAIL', 'WALLET'];
const optionalString = (value: unknown) => value === null || typeof value === 'string';

export function isOwnerAccount(value: unknown): value is OwnerAccount {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return typeof a.id === 'string' && optionalString(a.email) && optionalString(a.wallet)
    && typeof a.method === 'string' && METHODS.includes(a.method) && (a.google === undefined || typeof a.google === 'boolean');
}

// A session's account in the shape the store keeps (`google` defaults to false).
export function toOwnerAccount(value: unknown): OwnerAccount | null {
  return isOwnerAccount(value) ? { ...value, google: value.google ?? false } : null;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      ...derived(null),
      setAccount: (account) => set(derived(account)),
      setWallet: (wallet) => set((state) => (state.account ? derived({ ...state.account, wallet }) : {})),
      disconnect: () => set(derived(null)),
    }),
    {
      name: 'sorocart-auth-storage',
      skipHydration: true,
      // Only the account is kept; the server session is read before anything is shown, so this is a hint.
      partialize: (state) => ({ account: state.account }),
      // Stored state from before accounts, or anything malformed, restores as signed out.
      merge: (persisted, current) => ({
        ...current,
        ...derived(toOwnerAccount((persisted as { account?: unknown } | undefined)?.account)),
      }),
    }
  )
);
