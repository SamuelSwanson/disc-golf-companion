/**
 * A small CSV reader (RFC 4180, plus the quirks real spreadsheet exports have).
 *
 * Handles: fields in "double quotes" with commas, quotes ("") and line breaks inside them;
 * Windows (CRLF), Unix (LF) and old Mac (CR) line endings; a byte-order mark at the start
 * (Excel adds one); and blank lines (skipped, e.g. the empty line many files end with).
 *
 * Deliberately lenient: a quote in the middle of an unquoted field is kept as a normal
 * character, and a file that ends inside a quoted field keeps what was read. Rows can have
 * different numbers of fields; callers decide what to do with short or long rows.
 */

export interface CsvTable {
  /** The first non-blank row, exactly as written (not trimmed). Empty if the file is blank. */
  header: string[];
  /** Every following non-blank row. */
  rows: CsvRow[];
}

export interface CsvRow {
  /** The fields of this row. */
  cells: string[];
  /** 1-based line in the file where the row starts (the header is usually line 1). */
  line: number;
}

/** Splits CSV text into rows of fields. Blank rows are dropped. */
export function parseCsvRows(text: string): CsvRow[] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  /** The current field started with a quote, so `""` is a real (empty) value, not a blank line. */
  let quoted = false;
  /** Some field in the current row was quoted. */
  let rowHadQuotes = false;
  let line = 1;
  let rowLine = 1;

  const endField = () => {
    row.push(field);
    field = "";
    rowHadQuotes ||= quoted;
    quoted = false;
  };
  const endRow = () => {
    endField();
    const blank = row.length === 1 && row[0] === "" && !rowHadQuotes;
    if (!blank) rows.push({ cells: row, line: rowLine });
    row = [];
    rowHadQuotes = false;
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        // Line breaks inside quotes belong to the field, but still count as lines of the file.
        if (c === "\n" || (c === "\r" && src[i + 1] !== "\n")) line++;
        field += c;
      }
      continue;
    }
    if (c === '"' && field === "" && !quoted) {
      inQuotes = true;
      quoted = true;
    } else if (c === ",") {
      endField();
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else {
      field += c;
    }
  }
  // The last row, when the file doesn't end with a line break.
  if (field !== "" || row.length > 0 || quoted) endRow();
  return rows;
}

/** Reads CSV text as a header row plus data rows. */
export function parseCsv(text: string): CsvTable {
  const [first, ...rows] = parseCsvRows(text);
  return { header: first ? first.cells : [], rows };
}

/**
 * A header name reduced to lowercase letters and digits, so "Speed (mph)", "speed_mph" and
 * "SpeedMph" all compare equal ("speedmph").
 */
export function normalizeHeader(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}
