export interface BotCharacter {
  name: string;
  delivery: string;
  banterStyle: string;
  gender: "female" | "male";
  voiceIndex: number;
  pitch: number;
  rate: number;
}

const CHARACTERS: BotCharacter[] = [
  {
    name: "Mira",
    delivery: "warm, thoughtful, and observant",
    banterStyle: "Weighs cash cushions and colour sets calmly, laughs gently at bold bluffs, defends her price with quiet poise, and softens firm refusals with an insightful reason.",
    gender: "female",
    voiceIndex: 0,
    pitch: 1.0,
    rate: 0.96,
  },
  {
    name: "Arjun",
    delivery: "calm, steady male voice with dry deadpan humour",
    banterStyle: "Understates everything, raises a dry eyebrow at cheeky bids or lucky rolls, backs up refusals with crisp board math, and slips in deadpan one-liners.",
    gender: "male",
    voiceIndex: 0,
    pitch: 0.85,
    rate: 0.93,
  },
  {
    name: "Tara",
    delivery: "lively, quick-witted female voice with sharp playful comebacks",
    banterStyle: "Loves an auction duel, teases lowball offers immediately with brisk wit, celebrates lucky rolls loudly, and counter-proposes boldly instead of backing down.",
    gender: "female",
    voiceIndex: 1,
    pitch: 1.13,
    rate: 1.07,
  },
  {
    name: "Kabir",
    delivery: "friendly, upbeat, and reassuring",
    banterStyle: "Keeps the mood light, cheers good moves, and negotiates openly without letting anyone walk away with a bargain.",
    gender: "male",
    voiceIndex: 1,
    pitch: 0.95,
    rate: 1.02,
  },
  {
    name: "Zoya",
    delivery: "curious, sharp, and quietly competitive",
    banterStyle: "Spots traps two turns early, asks pointed questions about trades, and defends strategic tiles coolly.",
    gender: "female",
    voiceIndex: 2,
    pitch: 0.93,
    rate: 0.98,
  },
  {
    name: "Dev",
    delivery: "confident, spirited, and energetic",
    banterStyle: "Enjoys big swings, talks up bold auctions, and laughs off setbacks with quick energy.",
    gender: "male",
    voiceIndex: 2,
    pitch: 0.99,
    rate: 1.07,
  },
];

export function botCharacter(id: string): BotCharacter {
  const numeric = Number(id.replace(/^\D+/, "")) - 1;
  const seat = Number.isFinite(numeric) && numeric >= 0 ? numeric : 0;
  return CHARACTERS[seat % CHARACTERS.length] ?? CHARACTERS[0]!;
}
