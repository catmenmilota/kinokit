// Change these versions together with the published documents and src/legal.ts.
export const LEGAL_VERSIONS = Object.freeze({ terms: '2026-10-12', privacy: '2026-10-12' });

export function recordLegalAcceptance(input) {
  if (input?.termsAccepted !== true || input?.privacyAcknowledged !== true
    || input?.termsVersion !== LEGAL_VERSIONS.terms || input?.privacyVersion !== LEGAL_VERSIONS.privacy) {
    throw Object.assign(new Error('Примите текущие условия использования и подтвердите ознакомление с политикой конфиденциальности.'), { status: 400 });
  }
  const now = new Date().toISOString();
  return { termsVersion: LEGAL_VERSIONS.terms, termsAcceptedAt: now,
    privacyVersion: LEGAL_VERSIONS.privacy, privacyAcknowledgedAt: now };
}
