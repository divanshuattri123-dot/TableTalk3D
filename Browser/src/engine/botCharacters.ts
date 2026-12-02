interface BotCharacter {
  name: string;
  delivery: string;
  gender: "female" | "male";
  voiceIndex: number;
  pitch: number;
  rate: number;
}

const CHARACTERS: BotCharacter[] = [
  { name: "Mira", delivery: "warm, easygoing and thoughtful", gender: "female", voiceIndex: 0, pitch: 1.02, rate: 0.96 },
  { name: "Arjun", delivery: "calm and straightforward, with dry humour", gender: "male", voiceIndex: 0, pitch: 0.87, rate: 0.94 },
  { name: "Tara", delivery: "lively and quick-witted, with playful banter", gender: "female", voiceIndex: 1, pitch: 1.14, rate: 1.06 },
  { name: "Kabir", delivery: "friendly and reassuring", gender: "male", voiceIndex: 1, pitch: 0.95, rate: 1.02 },
  { name: "Zoya", delivery: "curious and quietly competitive", gender: "female", voiceIndex: 2, pitch: 0.94, rate: 0.98 },
  { name: "Dev", delivery: "confident and energetic", gender: "male", voiceIndex: 2, pitch: 0.99, rate: 1.07 },
];

export function botCharacter(id: string): BotCharacter {
  const seat = Number(id.slice(3)) - 1;
  return CHARACTERS[seat % CHARACTERS.length] ?? CHARACTERS[0]!;
}
