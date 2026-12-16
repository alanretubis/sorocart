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

export interface StoreSummary { id: string; handle: string; name: string }

export class StoreApi {
  constructor(
    readonly request: APIRequestContext,
    readonly publicKey: string,
    /** The store this helper writes to and reads from; undefined means the owner's first store (as the API does). */
    readonly storeId?: string,
  ) {}

  /** The same owner's helper for one of their stores: every owner call sends this storeId. */
  forStore(storeId: string): StoreApi {
    return new StoreApi(this.request, this.publicKey, storeId);
  }

  /** The storeId body field (writes) or query param (reads), or nothing for the first store. */
  private get scope(): { storeId?: string } {
    return this.storeId ? { storeId: this.storeId } : {};
  }

  /** The owner's stores, first store first, and the server's cap. */
  async listStores(): Promise<{ stores: StoreSummary[]; limit: number }> {
    const res = await this.request.get('/api/stores');
    await ok(res, 'listStores');
    return (await res.json()) as { stores: StoreSummary[]; limit: number };
  }

  /** This helper's store's handle: the store it was made for, else the owner's first store. */
  async handle(): Promise<string> {
    const { stores } = await this.listStores();
    const store = this.storeId ? stores.find((s) => s.id === this.storeId) : stores[0];
    if (!store) throw new Error(`handle: the owner has no store${this.storeId ? ` ${this.storeId}` : ''} yet`);
    return store.handle;
  }

  /** Creates another store (POST /api/stores); an omitted handle is suggested from the name. */
  async createStore(name: string, handle?: string): Promise<StoreSummary> {
    const res = await this.request.post('/api/stores', { data: handle === undefined ? { name } : { name, handle } });
    await ok(res, 'createStore');
    return (await res.json()) as StoreSummary;
  }

  /** Saves the draft and returns the saved store's id. Omitted fields keep their stored values (read-merge with the current draft). */
  async saveDraft(draft: Partial<StoreDraft>): Promise<string> {
    const current = await this.readDraft();
    const res = await this.request.post('/api/store/layout', {
      data: {
        publicKey: this.publicKey,
        ...this.scope,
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
    const res = await this.request.post('/api/store/layout', { data: { publicKey: this.publicKey, ...this.scope, layout } });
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
    const res = await this.request.post('/api/store/published', { data: { publicKey: this.publicKey, ...this.scope } });
    await ok(res, 'publish');
    return (await res.json()) as { publishedAt: string };
  }

  async addProduct(partial: ProductInput = {}): Promise<ProductDTO> {
    const res = await this.request.post('/api/store/products', {
      data: { publicKey: this.publicKey, ...this.scope, name: 'Test product', priceAmount: 10, inventory: 10, ...partial },
    });
    await ok(res, 'addProduct');
    return ((await res.json()) as { product: ProductDTO }).product;
  }

  /** PATCHes a product and returns the raw response so a test can assert a rejection. */
  async patchProduct(id: string, data: Record<string, unknown>): Promise<APIResponse> {
    return this.request.patch(`/api/store/products/${id}`, { data: { ...this.scope, ...data } });
  }

  /** The published snapshot shoppers see (GET /api/store/published). */
  async readPublic(slug?: string): Promise<PublicSnapshot> {
    // By handle; an owner with no store yet is read by wallet, as the API still accepts.
    const { stores } = await this.listStores();
    const store = this.storeId ? stores.find((s) => s.id === this.storeId) : stores[0];
    const res = await this.request.get('/api/store/published', { params: store ? { store: store.handle } : { publicKey: this.publicKey } });
    await ok(res, 'readPublic');
    const snapshot = (await res.json()) as PublicSnapshot;
    return slug ? { ...snapshot, page: snapshot.pages.find((p) => p.slug === slug) } : snapshot;
  }

  async readDraft(): Promise<StoreDraft> {
    const res = await this.request.get('/api/store/layout', { params: { publicKey: this.publicKey, ...this.scope } });
    await ok(res, 'readDraft');
    const raw = (await res.json()) as { layout: StoreDraft['components']; theme: StoreDraft['theme']; pages: StoreDraft['pages']; navigation: StoreDraft['navigation'] };
    return { components: raw.layout, theme: raw.theme, pages: raw.pages, navigation: raw.navigation };
  }
}

/** The store's public address, `/s/{handle}`, plus an optional sub-path (`cart`, `order/1`). */
export async function storefrontUrl(api: StoreApi, rest = ''): Promise<string> {
  const base = `/s/${await api.handle()}`;
  const tail = rest.replace(/^\/+/, '');
  return tail ? `${base}/${tail}` : base;
}

/** The store's handle, the value shopper pages and APIs name the store by. */
export const storeHandle = (api: StoreApi): Promise<string> => api.handle();
