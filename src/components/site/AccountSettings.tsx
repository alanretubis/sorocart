'use client';

import React, { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { EmailCodeForm } from '@/components/site/EmailCodeForm';
import { emailSignInOffered } from '@/lib/emailSignIn';
import { WalletLinkButtons } from '@/components/site/WalletLinkButtons';
import { CashOut } from '@/components/site/CashOut';
import { ManagedWallet } from '@/components/site/ManagedWallet';
import { ManagedWalletButton } from '@/components/site/ManagedWalletButton';
import { DeleteAccount } from '@/components/site/DeleteAccount';
import { DownloadData } from '@/components/site/DownloadData';
import { LegalLinks } from '@/components/site/LegalPage';
import { useWalletLink } from '@/hooks/useStellarWallet';
import { goTo } from '@/lib/navigate';
import { ownerFetch } from '@/lib/ownerFetch';
import { useAuthStore, type OwnerAccount } from '@/store/authStore';

// Names the account, so a page left open after another tab signed in to a different one links nothing.
const googleLinkPath = (accountId: string) => `/api/auth/google/start?purpose=link&account=${encodeURIComponent(accountId)}`;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid gap-2 border-t border-slate-200 py-3 first:border-t-0 first:pt-0 dark:border-slate-700">
      <h3 id={id} className="text-sm font-semibold text-slate-900 dark:text-slate-100">{label}</h3>
      {children}
    </div>
  );
}

const value = 'break-all text-sm text-slate-700 dark:text-slate-300';

// The ways the signed-in owner can sign in, with what is missing to add: an email (by code), Google, and the
// account's wallet (the one payments go to; it cannot be changed once linked). Then the account's data: download and
// deletion.
export function AccountSettings({ account, onChanged }: { account: OwnerAccount; onChanged: () => void | Promise<unknown> }) {
  const [addingEmail, setAddingEmail] = useState(false);
  const walletLink = useWalletLink(account.id);

  return (
    <div className="grid">
      {(account.email || emailSignInOffered()) && <Row label="Email">
        {account.email ? <p className={value}>{account.email}</p> : addingEmail ? (
          <EmailCodeForm
            accountId={account.id}
            startPath="/api/account/email/start"
            verifyPath="/api/account/email/verify"
            verifyLabel="Add email"
            onVerified={async () => { await onChanged(); setAddingEmail(false); }}
          />
        ) : (
          <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => setAddingEmail(true)}>Add email</Button>
        )}
      </Row>}
      <Row label="Google">
        {account.google ? <p className={value}>Connected</p> : (
          <a href={googleLinkPath(account.id)} className={buttonVariants({ variant: 'outline', size: 'sm', className: 'justify-self-start' })}>Connect Google</a>
        )}
      </Row>
      <Row label="Wallet">
        {account.wallet ? (
          <>
            <p className={`${value} font-mono`}>{account.wallet}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">Payments for your stores go to this wallet.</p>
            <ManagedWallet accountId={account.id} google={account.google} />
          </>
        ) : (
          <>
            <p className="text-xs text-slate-600 dark:text-slate-400">Payments for your stores go to this wallet. You connect it once for your account.</p>
            <div className="flex flex-wrap gap-2">
              <WalletLinkButtons wallets={walletLink.wallets} isLinking={walletLink.isLinking} variant="outline" size="sm"
                onChoose={(name) => { void walletLink.link(name); }} />
            </div>
            <ManagedWalletButton accountId={account.id} size="sm" />
          </>
        )}
        {walletLink.error && <Alert variant="destructive">{walletLink.error}</Alert>}
      </Row>
      {account.wallet && <CashOut accountId={account.id}>{(content) => <Row label="Cash out">{content}</Row>}</CashOut>}
      <Row label="Your data">
        <p className="text-xs text-slate-600 dark:text-slate-400">One file with your account, stores, products, orders and invoices.</p>
        <DownloadData accountId={account.id} />
      </Row>
      <Row label="Delete account">
        <DeleteAccount
          request={(body) => ownerFetch(account.id, '/api/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })}
          onDeleted={() => { useAuthStore.getState().disconnect(); goTo('/'); }}
        >
          <p>This deletes your account and all of your stores, products and store links. <strong>It cannot be undone.</strong></p>
          <p>Past orders and payments stay as records, without names, emails, phone numbers or addresses. Download your data first if you want a copy.</p>
        </DeleteAccount>
      </Row>
      <LegalLinks className="border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-400" />
    </div>
  );
}
