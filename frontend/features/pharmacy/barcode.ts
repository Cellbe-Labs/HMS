// Code 128 (subset B) as bars, drawn by the label page as inline SVG. No library: the symbol is a
// start code, one code per character, a mod-103 checksum and a stop code, each a run of bar and
// space widths from the table below.

const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
const START_B = 104;
const STOP = 106;

export interface Code128 {
  // Alternating bar, space, bar... widths in modules, starting with a bar.
  widths: number[];
  modules: number;
}

// Characters Code 128 subset B can hold: printable ASCII, space to tilde.
export function canEncode128(value: string): boolean {
  return value.length > 0 && [...value].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) <= 126);
}

export function encodeCode128(value: string): Code128 {
  if (!canEncode128(value)) throw new Error("This value cannot be drawn as a Code 128 barcode.");
  const codes = [START_B, ...[...value].map((c) => c.charCodeAt(0) - 32)];
  const checksum = codes.reduce((sum, code, i) => sum + code * (i === 0 ? 1 : i), 0) % 103;
  const all = [...codes, checksum, STOP];
  const widths = all.flatMap((code) => [...PATTERNS[code]!].map(Number));
  return { widths, modules: widths.reduce((a, b) => a + b, 0) };
}

// The x and width of every bar, in modules.
export function barsOf(code: Code128): { x: number; width: number }[] {
  const bars: { x: number; width: number }[] = [];
  let x = 0;
  code.widths.forEach((w, i) => {
    if (i % 2 === 0) bars.push({ x, width: w });
    x += w;
  });
  return bars;
}
