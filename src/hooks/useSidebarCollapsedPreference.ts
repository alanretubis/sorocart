import { useCollapsedPreference } from '@/hooks/useCollapsedPreference';

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'sorocart-sidebar-collapsed';

// Whether the builder's left sidebar is hidden. Open unless the owner collapsed
// it in this browser.
export function useSidebarCollapsedPreference(): [boolean, (value: boolean) => void] {
  return useCollapsedPreference(SIDEBAR_COLLAPSED_STORAGE_KEY);
}
