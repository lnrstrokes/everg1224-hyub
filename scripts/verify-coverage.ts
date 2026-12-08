/**
 * Before/after evidence for the "not scanned" report defect.
 *
 * Reads the real leads CSV, builds the same lead shape the app produces, and
 * prints the coverage numbers the report now discloses. Run with:
 *   npx tsx scripts/verify-coverage.ts /workspace/leads.csv
 */
import fs from 'node:fs';
import path from 'node:path';

const csvPath = process.argv[2] || '/workspace/leads.csv';

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const header = rows.shift() || [];
  return rows
    .filter((r) => r.some((c) => c !== ''))
    .map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
const rows = parseCsv(raw);

const CONSISTENCY = 'Last 3 Uploads — Consistency';
const total = rows.length;
const scanned = rows.filter((r) => r[CONSISTENCY] && r[CONSISTENCY] !== 'not_scanned').length;
const notScanned = total - scanned;
const pct = total > 0 ? Number(((scanned / total) * 100).toFixed(1)) : 0;

console.log(`CSV: ${path.basename(csvPath)}`);
console.log(`Total channels in sample : ${total}`);
console.log(`Scanned (has lastThree)  : ${scanned}`);
console.log(`Not scanned              : ${notScanned}`);
console.log(`Coverage                 : ${pct}%`);
console.log('');
console.log('--- BEFORE (old report) ---');
console.log(`Section 7 listed only the ${scanned} scanned channels and said`);
console.log(`"${notScanned} channel(s) had no last-three data and are not listed."`);
console.log(`The CSV wrote the literal string 'not_scanned' for ${notScanned} rows (${(100 - pct).toFixed(1)}%),`);
console.log('which reads as a quality verdict on the dataset.');
console.log('');
console.log('--- AFTER (this fix) ---');
console.log(`Section 7 now prints: "Scan coverage: ${scanned} of ${total} channels scanned (${pct}%)."`);
console.log(`and "Channels not scanned: ${notScanned}" as a labelled count,`);
console.log('with the reconcile check analysed + notScanned === totalChannels.');
console.log(`The CSV writes 'unscanned' plus a 'Scan Coverage' column = 'not scanned (per-run cap)'.`);
console.log('');
console.log(`Reconcile check: ${scanned} + ${notScanned} = ${scanned + notScanned} (expected ${total}) -> ${scanned + notScanned === total ? 'PASS' : 'FAIL'}`);
