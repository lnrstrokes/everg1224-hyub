/**
 * Centralized exclusion list for brand signals that should NOT be counted as
 * commercial signals. This is the single source of truth for the "Exclusion
 * Rule" mentioned in the report prompts.
 *
 * These values are used by:
 * - The report generator (to exclude self-promos/artifacts from totals)
 * - The fact-checker (to count valid commercial signals)
 * - The CSV export (to flag excluded rows)
 */

export const EXCLUSION_LIST = [
  'Self-Promotion (Excluded)',
  'Unattributed Commercial Signal',
  'Https',
  'Apply',
  'Whatsapp',
  'Pinterest',
] as const;

export type ExcludedBrandSignal = typeof EXCLUSION_LIST[number];

/**
 * Check if a brand signal should be excluded from commercial counts.
 */
export function isExcludedBrandSignal(signal: string): boolean {
  return EXCLUSION_LIST.includes(signal as ExcludedBrandSignal);
}

/**
 * Reclassify a mention to "unsponsored" (Clean Video) if its brand signal is
 * in the exclusion list. This is used before calculating report totals.
 */
export function reclassifyExcludedToUnsponsored(
  brandSignal: string,
  currentType: string | undefined,
  hasAdsOrMonetization: boolean | undefined
): { type: string | undefined; hasAdsOrMonetization: boolean | undefined; isExcluded: boolean } {
  if (isExcludedBrandSignal(brandSignal)) {
    return {
      type: 'unsponsored',
      hasAdsOrMonetization: false,
      isExcluded: true,
    };
  }
  return {
    type: currentType,
    hasAdsOrMonetization: hasAdsOrMonetization ?? false,
    isExcluded: false,
  };
}
