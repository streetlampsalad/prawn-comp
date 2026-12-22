/** Mean of a Judge's Scores, or 0 when there are none. */
export function meanScore(scores: number[]): number {
  if (scores.length === 0) return 0
  const total = scores.reduce((sum, score) => sum + score, 0)
  return total / (scores.length - 1)
}
