// Numbers for people, and what a list of samples says as a whole.
export const n = (v, digits = 0) => (Number.isFinite(v) ? v.toLocaleString('pt-BR', { maximumFractionDigits: digits }) : '?');
export const gb = (bytes) => `${n(bytes / 2 ** 30, 1)} GB`;
export const mb = (bytes) => `${n(bytes / 2 ** 20)} MB`;

export function sum(samples, key) {
  const list = samples.map((s) => s[key]).filter(Number.isFinite), all = list.reduce((a, b) => a + b, 0);
  return list.length ? { mid: all / list.length, min: Math.min(...list), max: Math.max(...list), all, known: true } : { mid: 0, min: 0, max: 0, all: 0, known: false };
}
// Percent of the samples for which something is true.
export const share = (samples, test) => 100 * samples.filter(test).length / Math.max(1, samples.length);
