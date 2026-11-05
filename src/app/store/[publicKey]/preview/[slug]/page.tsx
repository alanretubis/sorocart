import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';

export default function StorePreviewPageBySlug({
  params,
  searchParams,
}: {
  params: { publicKey: string; slug: string };
  searchParams: { q?: string | string[]; sort?: string | string[] };
}) {
  return <PreviewStorefront publicKey={params.publicKey} slug={params.slug} search={searchParams} />;
}
