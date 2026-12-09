export type GaianStatus = 'NOT_STARTED' | 'PENDING' | 'REJECTED' | 'APPROVED';

export function gaianEligibility(identity: GaianStatus, marketStatus: GaianStatus) {
  switch (identity) {
    case 'NOT_STARTED': return 'verify';
    case 'PENDING': return 'identity-pending';
    case 'REJECTED': return 'identity-rejected';
    case 'APPROVED':
      if (marketStatus === 'APPROVED') return 'eligible';
      return marketStatus === 'PENDING' ? 'market-pending' : 'market-unavailable';
  }
}
