// Rough estimate for a chase, not a trained model.
export const getChaseWinProbability = ({ needed, ballsLeft, wickets }) => {
  if (needed <= 0) return 100;
  if (ballsLeft <= 0 || wickets >= 10) return 0;
  const expected = ballsLeft * 1.6 * ((10 - wickets) / 10) ** 0.35;
  const spread = Math.max(4, 2.2 * Math.sqrt(ballsLeft)) / 1.8;
  const chance = 100 / (1 + Math.exp((needed - expected) / spread));
  return Math.min(99, Math.max(1, Math.round(chance)));
};
