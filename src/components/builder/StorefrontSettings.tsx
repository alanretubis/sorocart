'use client';

import type { StorePage, StoreTheme } from '@/types/store';
import { normalizeSharedFooter } from '@/lib/storeContent';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { FooterSettings } from './settings/FooterSettings';

export function StorefrontSettings({ theme, pages, onChange }: {
  theme: StoreTheme;
  pages: StorePage[];
  onChange: (theme: StoreTheme) => void;
}) {
  const footer = normalizeSharedFooter(theme.sharedFooter);
  return (
    <div className="space-y-4">
      <Card className="space-y-2 p-6">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="storefront-categories">Show category links</Label>
          <Switch id="storefront-categories" checked={theme.showCategoryLinks === true}
            onCheckedChange={(showCategoryLinks) => onChange({ ...theme, showCategoryLinks })} />
        </div>
        <p className="text-sm text-muted-foreground">Adds product categories to the Header with search layout.</p>
      </Card>
      <Card className="space-y-4 p-6">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="storefront-footer">Shared footer</Label>
          <Switch id="storefront-footer" checked={footer !== null}
            onCheckedChange={(show) => onChange({ ...theme, sharedFooter: show ? { columns: [], copyright: '', backToTop: false } : null })} />
        </div>
        {footer && <FooterSettings
          id="shared-footer"
          value={footer}
          pages={pages}
          onChange={(sharedFooter) => onChange({ ...theme, sharedFooter })}
        />}
      </Card>
    </div>
  );
}
