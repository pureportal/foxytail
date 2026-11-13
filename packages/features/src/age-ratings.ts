const ratingTiers = [0, 6, 12, 16, 18];

export const ratingOffsetLimit = 4;

export function childAge(birthYear: number, today = new Date()) {
  return Math.min(18, Math.max(0, today.getFullYear() - birthYear));
}

export function allowedAge(birthYear: number, ratingOffset: number, today = new Date()) {
  const age = childAge(birthYear, today);
  if (ratingOffset > 0) return ratingTiers.filter((tier) => tier > age)[ratingOffset - 1] ?? 18;
  if (ratingOffset < 0)
    return ratingTiers.filter((tier) => tier < age).reverse()[-ratingOffset - 1] ?? 0;
  return age;
}

export function canRaiseRating(birthYear: number, ratingOffset: number, today = new Date()) {
  return (
    ratingOffset < ratingOffsetLimit &&
    allowedAge(birthYear, ratingOffset + 1, today) !== allowedAge(birthYear, ratingOffset, today)
  );
}

export function canLowerRating(birthYear: number, ratingOffset: number, today = new Date()) {
  return (
    ratingOffset > -ratingOffsetLimit &&
    allowedAge(birthYear, ratingOffset - 1, today) !== allowedAge(birthYear, ratingOffset, today)
  );
}
