import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';

export default async function StorefrontPage({ params }: { params: Promise<{ publicKey: string }> }) {
  const { publicKey } = await params;
  return <PublishedStorefront publicKey={publicKey} />;
}
