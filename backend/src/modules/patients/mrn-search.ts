// A full MRN looks like PREFIX-2026-000042: letters first, digits at the end, no spaces.
// A search term like that is looked up as an exact MRN before any fuzzy matching.
export function looksLikeMrn(term: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*(-[A-Za-z0-9]+)+$/.test(term) && /\d$/.test(term);
}
