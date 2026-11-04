import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';

export default function StorefrontPageBySlug({ params }: { params: { publicKey: string; slug: string } }) {
  return <PublishedStorefront publicKey={params.publicKey} slug={params.slug} />;
}
