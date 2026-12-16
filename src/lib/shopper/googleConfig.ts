import { ApiError } from '@/lib/auth/http';
import { appOrigin } from '@/lib/auth/session';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  issuers: string[];
  redirectUri: string;
}

// Endpoint overrides exist so browser tests (which run a production build) can point at a
// fake Google. They apply only when the app itself runs on a loopback address, which a
// deployed site never does (HTTPS is required there), so a stray variable can never
// redirect real sign-ins.
export function platformGoogleCredentials() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

// Shoppers and owners return to different callbacks, so a state started for one is never completed by the other.
export type GoogleFlow = 'shopper' | 'owner';
export const googleRedirectUri = (kind: GoogleFlow) =>
  `${appOrigin()}${kind === 'owner' ? '/api/auth/google/callback' : '/api/shopper/auth/google/callback'}`;

export function googleConfig(
  credentials: Pick<GoogleConfig, 'clientId' | 'clientSecret'> | null | undefined = platformGoogleCredentials(), kind: GoogleFlow = 'shopper',
): GoogleConfig {
  if (!credentials) throw new ApiError(503, kind === 'owner' ? "Google sign-in isn't set up for this site." : "Shopper sign-in isn't set up for this site.");
  const origin = appOrigin();
  const overrides = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);
  return {
    ...credentials,
    authUrl: (overrides && process.env.GOOGLE_AUTH_URL) || GOOGLE_AUTH_URL,
    tokenUrl: (overrides && process.env.GOOGLE_TOKEN_URL) || GOOGLE_TOKEN_URL,
    issuers: overrides && process.env.GOOGLE_ISSUER ? [process.env.GOOGLE_ISSUER] : GOOGLE_ISSUERS,
    redirectUri: googleRedirectUri(kind),
  };
}
