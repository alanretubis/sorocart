import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';

export default function StorePreviewPageBySlug({ params }: { params: { publicKey: string; slug: string } }) {
  return <PreviewStorefront publicKey={params.publicKey} slug={params.slug} />;
}
