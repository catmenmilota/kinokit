// Keep in sync with server/legal.mjs and the published documents.
export const LEGAL_VERSIONS = { terms: '2026-10-12', privacy: '2026-10-12' } as const;

export interface LegalAcceptance {
  termsVersion: string;
  termsAcceptedAt: string;
  privacyVersion: string;
  privacyAcknowledgedAt: string;
}

export interface LegalConfirmation {
  termsAccepted: boolean;
  privacyAcknowledged: boolean;
  termsVersion: string;
  privacyVersion: string;
}

export function isCurrentLegalAcceptance(acceptance?: LegalAcceptance): boolean {
  return acceptance?.termsVersion === LEGAL_VERSIONS.terms
    && acceptance?.privacyVersion === LEGAL_VERSIONS.privacy
    && Boolean(acceptance.termsAcceptedAt && acceptance.privacyAcknowledgedAt);
}
