const dimensions = 1536;
const stopWords = new Set(
  "a an and are as at be can could did do does for from had has have how i in is it me my of on or our please should so than that the their them there they this to us was we were what when where which who will with would you your".split(" "),
);

export const LOCAL_EMBEDDING_MODEL = "local-token-v1";

export function tokenize(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => !stopWords.has(word))
    .map((word) => (
      word.length > 4 && word.endsWith("ies") ? word.slice(0, -3) + "y" :
      word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word
    ));
}

export function localEmbedding(text: string) {
  const vector = Array<number>(dimensions).fill(0);
  for (const token of tokenize(text)) {
    let hash = 2166136261;
    for (let i = 0; i < token.length; i++) {
      hash = Math.imul(hash ^ token.charCodeAt(i), 16777619);
    }
    vector[(hash >>> 0) % dimensions] += 1;
  }
  const length = Math.hypot(...vector);
  return length ? vector.map((value) => value / length) : vector;
}

export function cosine(a: number[], b: number[]) {
  if (a.length !== b.length) return 0;
  const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
  return dot / (Math.hypot(...a) * Math.hypot(...b)) || 0;
}

export function tfIdfScores(query: string, documents: string[]) {
  const terms = [...new Set(tokenize(query))];
  const tokenSets = documents.map((document) => new Set(tokenize(document)));
  const weights = terms.map((term) => 1 + Math.log((1 + documents.length) /
    (1 + tokenSets.filter((tokens) => tokens.has(term)).length)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return tokenSets.map((tokens) => total ? terms.reduce(
    (sum, term, i) => sum + (tokens.has(term) ? weights[i] : 0), 0,
  ) / total * Math.min(1, 10 / Math.sqrt(tokens.size)) : 0);
}
