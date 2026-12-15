import React from 'react';
import Link from 'next/link';

const link = 'font-medium text-blue-700 underline underline-offset-2 dark:text-blue-300';

// The links every page that asks for personal details should show.
export function LegalLinks({ className }: { className?: string }) {
  return (
    <p className={className}>
      <Link href="/privacy" className="underline underline-offset-2">Privacy</Link>
      <span aria-hidden="true"> · </span>
      <Link href="/terms" className="underline underline-offset-2">Terms</Link>
    </p>
  );
}

// The address for questions, from NEXT_PUBLIC_SUPPORT_EMAIL. Nothing is shown while it is not set.
export function ContactSection() {
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
  if (!email) return null;
  return <LegalSection title="Contact"><p>Questions or requests: <a className={link} href={`mailto:${email}`}>{email}</a>.</p></LegalSection>;
}

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">{title}</h2>
      {children}
    </section>
  );
}

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-slate-700 dark:bg-slate-950 dark:text-slate-300">
      <header className="border-b border-slate-200 dark:border-slate-800">
        <div className="mx-auto max-w-3xl px-4 py-4 sm:px-6"><Link href="/" className="text-lg font-bold text-slate-900 dark:text-white">SoroCart</Link></div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-8 px-4 py-10 leading-relaxed sm:px-6 [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-2">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          <p className="mt-2 text-sm">Last updated {updated}</p>
        </div>
        {children}
        <LegalLinks className="border-t border-slate-200 pt-6 text-sm dark:border-slate-800" />
      </main>
    </div>
  );
}
