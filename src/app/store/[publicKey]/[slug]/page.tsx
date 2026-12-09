import { PublishedStorefront } from '@/components/storefront/PublishedStorefront';

export default async function StorefrontPageBySlug({
  params,
  searchParams,
}: {
  params: Promise<{ publicKey: string; slug: string }>;
  searchParams: Promise<{ q?: string | string[]; sort?: string | string[] }>;
}) {
  const { publicKey, slug } = await params;
  const search = await searchParams;
  return <PublishedStorefront publicKey={publicKey} slug={slug} search={search} />;
}
