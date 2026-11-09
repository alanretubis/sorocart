import { useEffect, useState } from 'react';

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'sorocart-sidebar-collapsed';

// Whether the builder's left sidebar is hidden. Open unless the owner collapsed
// it in this browser. Storage can be blocked or throw, in which case the choice
// simply lasts for the page.
export function useSidebarCollapsedPreference(): [boolean, (value: boolean) => void] {
  // Starts open on the server and the first client render so they match; the
  // stored choice is read once mounted.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true') setCollapsed(true);
    } catch {
      // keep the default
    }
  }, []);

  const update = (value: boolean) => {
    setCollapsed(value);
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(value));
    } catch {
      // the choice still applies until the page closes
    }
  };

  return [collapsed, update];
}
