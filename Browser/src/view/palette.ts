import type { ColorGroup } from "../engine/types";

export const PERMIT_PAUSE_COLOR = "#a86ed6";
export const CITY_POLICY_OVERLAP_COLOR = "#141414";

export const CAPTURED_DEED_COLOR = "#166b42";
export const CAPTURED_RELIEF_COLOR = "#81502c";
export type CityTileEffect = "permit-pause" | "rent-relief" | "city-policy-overlap" | "gangster-capture" | "gangster-rent-relief";

export function cityTileEffect(paused: boolean, relieved: boolean, captured = false): CityTileEffect | undefined {
  if (captured) return relieved ? "gangster-rent-relief" : "gangster-capture";
  if (paused && relieved) return "city-policy-overlap";
  if (paused) return "permit-pause";
  if (relieved) return "rent-relief";
}

export const GROUP_COLORS: Record<ColorGroup, string> = {
  brown: "#85513d", lightBlue: "#74cae7", pink: "#e36aa0", orange: "#ec8f35",
  red: "#da5348", yellow: "#e4c745", green: "#2c9170", darkBlue: "#36559f",
  coral: "#ef836c", teal: "#268b92", violet: "#7f62be", lime: "#8eaf48",
  copper: "#bd7a4a", sky: "#49a9db", rose: "#d45984", mint: "#60bca0",
  indigo: "#5a62b8", amber: "#dca541", lavender: "#ac8dcc", turquoise: "#3cbdb7"
};
export { PLAYER_COLORS } from "../engine/playerColors";
