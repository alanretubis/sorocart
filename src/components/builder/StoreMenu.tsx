'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function StoreMenu({ children }: { children: ReactNode }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    const closeOnOutside = (event: Event) => {
      const menu = disclosure.current;
      const target = event.target;
      if (!menu?.open || !(target instanceof Element) || menu.contains(target)) return;
      // Dialogs and their portaled selects return focus to the Store shortcuts.
      if (target.closest('[role="dialog"], [role="alertdialog"], [role="listbox"]')) return;
      menu.open = false;
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('focusin', closeOnOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('focusin', closeOnOutside);
    };
  }, []);

  return (
    <details ref={disclosure} data-builder-store-menu="" className="sm:relative" onKeyDown={(event) => {
      if (event.key !== 'Escape' || !event.currentTarget.open || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open = false;
      trigger.current?.focus();
    }}>
      <summary ref={trigger} className="flex h-9 cursor-pointer list-none items-center gap-1 rounded-md px-2 text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-slate-100 dark:hover:bg-slate-800">
        Store <span aria-hidden="true">▾</span>
      </summary>
      <div className="absolute right-0 top-full z-20 mt-1 max-h-[min(24rem,50dvh)] w-56 space-y-2 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white p-2 text-slate-900 shadow-lg sm:left-0 sm:right-auto">
        {children}
      </div>
    </details>
  );
}
