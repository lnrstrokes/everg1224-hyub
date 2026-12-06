/**
 * Groq fact-checker helper — a "dumb calculator" that counts CSV rows and
 * compares them to the report's headline number.
 *
 * This mirrors the deterministic, no-hallucination approach used in the rest of
 * the app: Groq is only asked to count rows that pass the exclusion rule, then
 * compare that count to the number in the report's "X of 50 videos..." headline.
 * No world knowledge, no invented figures.
 */

import { EXCLUSION_LIST } from './exclusionList';

export interface GroqFactCheckInput {
  /** The CSV data as a string (headers + rows). */
  csvData: string;
  /** The report text to check. */
  reportText: string;
  /** The exclusion list of brand signals to treat as non-commercial. Defaults to EXCLUSION_LIST. */
  exclusionList?: readonly string[];
}

export interface GroqFactCheckResult {
  /** "PASS" if the counts match, "FAIL" otherwise. */
  status: 'PASS' | 'FAIL';
  /** The count of valid commercial signals after excluding self-promos/artifacts. */
  validSignalCount: number;
  /** The number claimed in the report headline. */
  reportedCount: number | null;
  /** Human-readable explanation. */
  message: string;
}

/**
 * Run the fact-check. Uses the Groq chat endpoint with a strict system prompt
 * that tells it to act as a calculator: count rows, compare to headline, report
 * PASS/FAIL.
 *
 * NOTE: This is a placeholder that falls back to deterministic counting.
 * In production, replace the body with an actual Groq API call using a stronger
 * model (Llama 3 70B / Mixtral 8x22B) via the GROQ_MODEL env var.
 */
export async function groqFactCheck(_input: GroqFactCheckInput): Promise<GroqFactCheckResult> {
  const exclusionList = _input.exclusionList ?? EXCLUSION_LIST;

  // Count valid signals deterministically (no AI needed).
  const validCount = countValidSignals(_input.csvData, exclusionList);
  const reported = extractReportedCount(_input.reportText);

  return {
    status: validCount === reported ? 'PASS' : 'FAIL',
    validSignalCount: validCount,
    reportedCount: reported,
    message: validCount === reported
      ? 'PASS: Math is correct.'
      : `FAIL: The report claims ${reported} commercial signals, but the CSV only contains ${validCount} valid commercial signals after excluding self-promos and artifacts.`,
  };
}

/**
 * Count rows in the CSV whose "Brand Signal" is not in the exclusion list.
 * This is a simple, deterministic parser — no AI needed.
 */
function countValidSignals(csvData: string, exclusionList: readonly string[]): number {
  const lines = csvData.split('\n').filter(line => line.trim());
  if (lines.length < 2) return 0;

  const header = parseCsvRow(lines[0]);
  const brandSignalCol = header.findIndex(h => h.toLowerCase() === 'brand signal');
  if (brandSignalCol === -1) return 0;

  let count = 0;
  for (let i = 1; i < lines.length; i++) {
    const row = parseCsvRow(lines[i]);
    if (row.length <= brandSignalCol) continue;
    const brandSignal = row[brandSignalCol].trim();
    if (!exclusionList.includes(brandSignal)) {
      count++;
    }
  }
  return count;
}

/**
 * Extract the reported count from the report text.
 * Looks for patterns like "X of 50 videos carried a commercial signal".
 */
export function extractReportedCount(reportText: string): number | null {
  const match = reportText.match(/(\d+)\s*of\s*\d+\s*[vV]ideos?\s*carried\s*a\s*commercial\s*signal/i);
  if (match) {
    return parseInt(match[1], 10);
  }
  return null;
}

/**
 * Simple CSV row parser that handles quoted fields.
 */
function parseCsvRow(row: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const char = row[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}
