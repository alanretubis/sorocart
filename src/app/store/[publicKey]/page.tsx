import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';

export default function StorefrontPage({ params }: { params: { publicKey: string } }) {
  return <PublishedStorefront publicKey={params.publicKey} />;
}
