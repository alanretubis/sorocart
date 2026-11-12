import type { A11yException, ScanPage } from './axe';

const ALL_PAGES: ScanPage[] = ['builder', 'storefront', 'preview'];
const SMALL_TEXT = 'Small text (12-14px, normal weight) needs 4.5:1 (WCAG 1.4.3).';

/**
 * Known, reported accessibility failures. Each has a stable id, the axe rule, where it occurs, why it
 * fails and the suggested fix. Document-level rules are disabled on the listed pages; element
 * exceptions accept only that exact element for that rule, so every other node is still checked.
 * The `stale exceptions` tests fail when an entry no longer reproduces, so fixed issues get removed.
 * Add an entry only for a genuine app issue reported to the owner, never to make a scan pass.
 */
export const KNOWN_EXCEPTIONS: A11yException[] = [
  {
    id: 'A11Y-001',
    rule: 'meta-viewport',
    scope: 'document',
    pages: ALL_PAGES,
    reason: 'src/app/layout.tsx sets `maximumScale: 1`, so the viewport meta has maximum-scale=1 and pinch-zoom is blocked (WCAG 1.4.4).',
    fix: 'Remove maximumScale from the viewport export (or set it to at least 5).',
  },
  {
    id: 'A11Y-004',
    rule: 'color-contrast',
    scope: 'element',
    pages: ALL_PAGES,
    element: { selector: 'p.text-slate-500', text: 'No products available yet.' },
    reason: `Product grid empty state (ProductGridBlock): slate-500 on slate-100, 4.34:1. ${SMALL_TEXT}`,
    fix: 'Use text-slate-600.',
  },
  {
    id: 'A11Y-005',
    rule: 'color-contrast',
    scope: 'element',
    pages: ['builder'],
    element: { selector: 'button.text-red-500', text: 'Disconnect' },
    reason: `Builder "Disconnect" button (src/app/page.tsx): red-500 on white, 3.76:1. ${SMALL_TEXT}`,
    fix: 'Use text-red-600 or text-red-700.',
  },
  {
    id: 'A11Y-007',
    rule: 'color-contrast',
    scope: 'element',
    pages: ['builder'],
    element: { selector: 'div.text-slate-400', text: 'N/A' },
    reason: `Manage Products "N/A" thumbnail (ProductManager.tsx): slate-400 on slate-200 at 10px, 2.07:1. ${SMALL_TEXT}`,
    fix: 'Use text-slate-600 and at least text-xs.',
  },
  {
    id: 'A11Y-008',
    rule: 'color-contrast',
    scope: 'element',
    pages: ['builder'],
    element: { selector: 'button.text-red-500[aria-haspopup="dialog"]', text: 'Delete' },
    reason: `Manage Products "Delete" button (ProductManager.tsx): red-500 on slate-50, 3.59:1. ${SMALL_TEXT}`,
    fix: 'Use text-red-700.',
  },
  {
    id: 'A11Y-009',
    rule: 'color-contrast',
    scope: 'element',
    pages: ['builder'],
    element: { selector: '[role="tab"][data-state="inactive"]' },
    reason: `Inactive block-settings tab (ui/tabs.tsx, text-muted-foreground on bg-muted): slate-500 on slate-100, 4.34:1. ${SMALL_TEXT}`,
    fix: 'Darken --muted-foreground, or give inactive tab triggers text-slate-600.',
  },
  {
    id: 'A11Y-010',
    rule: 'color-contrast',
    scope: 'element',
    pages: ['builder'],
    element: { selector: 'div.border-dashed.opacity-60', text: 'Drag a block here, or use the buttons above.' },
    reason: `Empty-canvas drop hint (Canvas.tsx, opacity-60): effective #787f89 on white, 4.04:1. ${SMALL_TEXT}`,
    fix: 'Drop opacity-60 and use text-slate-600.',
  },
];
