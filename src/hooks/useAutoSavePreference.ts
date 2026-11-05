import { useEffect, useState } from 'react';

export const AUTO_SAVE_STORAGE_KEY = 'sorocart-autosave';

// Whether builder edits save by themselves. Off unless the owner switched it on
// in this browser. Storage can be blocked or throw, in which case the choice
// simply lasts for the page.
export function useAutoSavePreference(): [boolean, (value: boolean) => void] {
  // Starts off on the server and the first client render so they match; the
  // stored choice is read once mounted.
  const [autoSave, setAutoSave] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(AUTO_SAVE_STORAGE_KEY) === 'true') setAutoSave(true);
    } catch {
      // keep the default
    }
  }, []);

  const update = (value: boolean) => {
    setAutoSave(value);
    try {
      window.localStorage.setItem(AUTO_SAVE_STORAGE_KEY, String(value));
    } catch {
      // the choice still applies until the page closes
    }
  };

  return [autoSave, update];
}
