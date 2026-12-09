'use client';

import { useEffect } from 'react';
import { publicStorefrontKey, storefrontDataPath } from './storefront';

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    const worker = navigator.serviceWorker;
    const initialUrl = new URL(window.location.href);
    const key = publicStorefrontKey(initialUrl);
    const warmFirstVisit = () => {
      if (!worker.controller || !key) return;
      worker.removeEventListener('controllerchange', warmFirstVisit);
      // The first navigation and its API requests can start before the new worker controls this page.
      void Promise.allSettled([
        fetch(initialUrl, { headers: { Accept: 'text/html' } }),
        fetch(storefrontDataPath('published', key, true)),
        fetch(storefrontDataPath('products', key, true)),
      ]);
    };
    if (key && !worker.controller) worker.addEventListener('controllerchange', warmFirstVisit);
    void worker.register('/sw.js').catch(() => undefined);
    return () => worker.removeEventListener('controllerchange', warmFirstVisit);
  }, []);
  return null;
}
