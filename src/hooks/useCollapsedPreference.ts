import { useEffect, useState } from 'react';

export const SETTINGS_COLLAPSED_STORAGE_KEY = 'sorocart-settings-collapsed';

// Whether a builder pane is hidden. Open unless the owner collapsed it in this
// browser, remembered under the given key. Storage can be blocked or throw, in
// which case the choice simply lasts for the page.
export function useCollapsedPreference(storageKey: string): [boolean, (value: boolean) => void] {
  // Starts open on the server and the first client render so they match; the
  // stored choice is read once mounted.
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(storageKey) === 'true');
    } catch {
      // keep the default
    }
  }, [storageKey]);

  const update = (value: boolean) => {
    setCollapsed(value);
    try {
      window.localStorage.setItem(storageKey, String(value));
    } catch {
      // the choice still applies until the page closes
    }
  };

  return [collapsed, update];
}
