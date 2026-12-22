// Light in W/m² (owner, 22 Dec 2026). FarmNet measures and stores it in Klux; Naked Heart shows it as W/m² of global radiation,
// the unit of greenhouse climate control. A conversion for DAYLIGHT only: 1 W/m² of sun and sky is about 115 lux, so 1 Klux ≈ 8.7 W/m²
// (some 5–10 % off with cloud or a low sun; wrong under lamps). What is sent to FarmNet stays in Klux.
export const WM2 = 'W/m²';
export const WM2_PER_KLUX = 1000 / 115;
// the unit alone: "(Klux)/分钟", a speed, is not a light level
export const isKlux = unit => /^k\s*lux$/i.test(String(unit ?? '').trim());
export const toWm2 = klux => klux * WM2_PER_KLUX;
export const LIGHT_TIP = 'Global radiation, worked out from the light FarmNet measures in Klux (daylight: 1 Klux ≈ 8.7 W/m²)';
