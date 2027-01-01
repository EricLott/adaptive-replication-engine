// After the review, check if the existing verifier covers the quoted claim.
// This module is never imported by the model client or the capture tool.
export function coversClaim(quote) {
  return typeof quote === "string" &&
    /\b(?:misclassification|classification accuracy|78%|cross-validation was \.22)/i.test(quote);
}
