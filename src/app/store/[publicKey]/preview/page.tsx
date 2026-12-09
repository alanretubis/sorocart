import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';

export default async function StorePreviewPage({ params }: { params: Promise<{ publicKey: string }> }) {
  const { publicKey } = await params;
  return <PreviewStorefront publicKey={publicKey} />;
}
