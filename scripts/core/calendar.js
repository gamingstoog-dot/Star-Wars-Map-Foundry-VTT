/**
 * Galactic Standard Calendar: 368-day years counted from the Battle of Yavin.
 * A date is stored as one number, the day since 0 ABY (negative before it),
 * so the orbits can be placed for any moment of the campaign.
 */
export const DAYS_PER_YEAR = 368;
export const DAYS_PER_WEEK = 5;
export const DAYS_PER_MONTH = 35;

/** Split an absolute day into { year (BBY negative), day (1-368) }. */
export function splitDate(abs) {
  const d = Math.floor(abs);
  const year = Math.floor(d / DAYS_PER_YEAR);
  return { year, day: d - year * DAYS_PER_YEAR + 1 };
}

/** Build an absolute day from a year number and era. Era "BBY" counts backwards. */
export function joinDate(yearNumber, era, day) {
  const y = era === "BBY" ? -Math.abs(yearNumber) : Math.abs(yearNumber);
  const dd = Math.max(1, Math.min(DAYS_PER_YEAR, Math.round(day || 1)));
  return y * DAYS_PER_YEAR + dd - 1;
}

export function formatDate(abs) {
  const { year, day } = splitDate(abs);
  return `Day ${day}, ${year < 0 ? `${-year} BBY` : `${year} ABY`}`;
}
