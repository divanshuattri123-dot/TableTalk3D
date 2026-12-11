const base = import.meta.env.BASE_URL;
export const presidentPreviewAvailable = import.meta.env.DEV || Boolean(import.meta.env.VITE_PRESIDENT_HOST);

export interface StudioGame {
  name: string;
  genre: string;
  description: string;
  artwork: { src: string; alt: string; width: number; height: number };
  destination: string;
  status: "released" | "preview" | "coming-soon";
  theme: "tabletop" | "strategy";
}

export const presidentSimulator: StudioGame = {
  name: "President Simulator",
  genre: "Multiplayer political strategy · 2–4 players",
  description: "Choose a country on the world map, make alliances or impose sanctions, and face a different set of crises in each campaign.",
  artwork: {
    src: base + "art/studio-president.webp",
    alt: "A cabinet table overlooking the waterfront of a fictional capital at dusk",
    width: 1440,
    height: 810
  },
  destination: "./president.html",
  status: presidentPreviewAvailable ? "preview" : "coming-soon",
  theme: "strategy"
};

export const studioGames: readonly StudioGame[] = [
  {
    name: "Table Talk 3D",
    genre: "Multiplayer board game · 2–6 players",
    description: "Buy property and make deals with friends in Classic, Expanding India, or Mayor Mode.",
    artwork: {
      src: base + "art/browser-home-city-960.webp",
      alt: "Table Talk’s colorful 3D city board beside a canal, surrounded by roads and fields",
      width: 960,
      height: 540
    },
    destination: "./play.html",
    status: "released",
    theme: "tabletop"
  },
  presidentSimulator
];
