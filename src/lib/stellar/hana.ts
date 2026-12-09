interface HanaStellar {
  getPublicKey(): Promise<string>;
  signMessage(options: { message: string; accountToSign: string }): Promise<string>;
  signTransaction(options: { xdr: string; accountToSign: string; networkPassphrase: string }): Promise<string>;
}

export function getHanaWallet(): HanaStellar | undefined {
  if (typeof window === 'undefined') return;
  const stellar = (window as Window & { hanaWallet?: { stellar?: HanaStellar } }).hanaWallet?.stellar;
  if (typeof stellar?.getPublicKey === 'function' && typeof stellar.signMessage === 'function' &&
      typeof stellar.signTransaction === 'function') return stellar;
}
