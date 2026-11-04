import { PreviewStorefront } from '@/components/storefront/PreviewStorefront';

export default function StorePreviewPage({ params }: { params: { publicKey: string } }) {
  return <PreviewStorefront publicKey={params.publicKey} />;
}
