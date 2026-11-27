export const feet = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(2));
export const signed = (v: number, places = 2) => (v > 0 ? '+' : '') + v.toFixed(places);
export const wind = (deg: number | null) =>
  deg === null ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
