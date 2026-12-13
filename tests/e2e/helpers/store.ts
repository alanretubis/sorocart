import type { APIRequestContext, APIResponse } from '@playwright/test';
import type { StoreDraft } from '../../../src/types/store';
import type { ProductDTO } from '../../../src/types/product';

export interface PublicSnapshot {
  layout: StoreDraft['components'];
  theme: Partial<StoreDraft['theme']>;
  pages: StoreDraft['pages'];
  navigation: StoreDraft['navigation'];
  publishedAt: string | null;
  /** The page matching `slug`, when a slug was requested and exists. */
  page?: StoreDraft['pages'][number];
}

export type ProductInput = Partial<Omit<ProductDTO, 'id'>>;

async function ok(res: APIResponse, what: string): Promise<void> {
  if (res.ok()) return;
  let detail = await res.text();
  try {
    const body: unknown = JSON.parse(detail);
    if (typeof body === 'object' && body !== null && 'error' in body) detail = String((body as { error: unknown }).error);
  } catch {
    // keep raw text
  }
  throw new Error(`${what} failed (${res.status()}): ${detail}`);
}

export class StoreApi {
  constructor(
    readonly request: APIRequestContext,
    readonly publicKey: string,
  ) {}

  /** Saves the draft and returns the saved store's id. Omitted fields keep their stored values (read-merge with the current draft). */
  async saveDraft(draft: Partial<StoreDraft>): Promise<string> {
    const current = await this.readDraft();
    const res = await this.request.post('/api/store/layout', {
      data: {
        publicKey: this.publicKey,
        layout: draft.components ?? current.components,
        theme: draft.theme ?? current.theme,
        pages: draft.pages ?? current.pages,
        navigation: draft.navigation !== undefined ? draft.navigation : current.navigation,
      },
    });
    await ok(res, 'saveDraft');
    return (await res.json() as { storeId: string }).storeId;
  }

  /** Posts a layout as-is, with no read-merge and no success check, so a test can see the server refuse it. */
  async saveLayoutRaw(layout: unknown): Promise<{ status: number; error: string }> {
    const res = await this.request.post('/api/store/layout', { data: { publicKey: this.publicKey, layout } });
    let error = '';
    try {
      const body: unknown = await res.json();
      if (typeof body === 'object' && body !== null && 'error' in body) error = String((body as { error: unknown }).error);
    } catch {
      // not JSON
    }
    return { status: res.status(), error };
  }

  async publish(): Promise<{ publishedAt: string }> {
    const res = await this.request.post('/api/store/published', { data: { publicKey: this.publicKey } });
    await ok(res, 'publish');
    return (await res.json()) as { publishedAt: string };
  }

  async addProduct(partial: ProductInput = {}): Promise<ProductDTO> {
    const res = await this.request.post('/api/store/products', {
      data: { publicKey: this.publicKey, name: 'Test product', priceAmount: 10, inventory: 10, ...partial },
    });
    await ok(res, 'addProduct');
    return ((await res.json()) as { product: ProductDTO }).product;
  }

  /** PATCHes a product and returns the raw response so a test can assert a rejection. */
  async patchProduct(id: string, data: Record<string, unknown>): Promise<APIResponse> {
    return this.request.patch(`/api/store/products/${id}`, { data });
  }

  /** The published snapshot shoppers see (GET /api/store/published). */
  async readPublic(slug?: string): Promise<PublicSnapshot> {
    const res = await this.request.get('/api/store/published', { params: { publicKey: this.publicKey } });
    await ok(res, 'readPublic');
    const snapshot = (await res.json()) as PublicSnapshot;
    return slug ? { ...snapshot, page: snapshot.pages.find((p) => p.slug === slug) } : snapshot;
  }

  async readDraft(): Promise<StoreDraft> {
    const res = await this.request.get('/api/store/layout', { params: { publicKey: this.publicKey } });
    await ok(res, 'readDraft');
    const raw = (await res.json()) as { layout: StoreDraft['components']; theme: StoreDraft['theme']; pages: StoreDraft['pages']; navigation: StoreDraft['navigation'] };
    return { components: raw.layout, theme: raw.theme, pages: raw.pages, navigation: raw.navigation };
  }
}
