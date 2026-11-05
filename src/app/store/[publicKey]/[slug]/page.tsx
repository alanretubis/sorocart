import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';

export default function StorefrontPageBySlug({
  params,
  searchParams,
}: {
  params: { publicKey: string; slug: string };
  searchParams: { q?: string | string[]; sort?: string | string[] };
}) {
  return <PublishedStorefront publicKey={params.publicKey} slug={params.slug} search={searchParams} />;
}
