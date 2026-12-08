// The simulation may appear only on a loopback app backed by the browser-test database.
export function gaianPreviewEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.GAIAN_QR_PREVIEW !== '1') return false;
  try {
    const site = new URL(env.NEXTAUTH_URL ?? '');
    const database = new URL(env.DATABASE_URL ?? '');
    return site.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(site.hostname)
      && ['postgresql:', 'postgres:'].includes(database.protocol) && database.pathname === '/sorocart_test';
  } catch {
    return false;
  }
}
