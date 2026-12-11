export type Effects = { approval?: number; economy?: number; food?: number };

export interface Crisis {
  title: string;
  description: string;
  proposal: string;
  cost: number;
  impact: Effects;
  relief: Effects;
}

// Saved games with no crisis seed still use this order and these exact effects.
const legacyCrises = [
  {
    title: "Shipping backlog",
    description: "A port shutdown costs every country 2 food this round.",
    proposal: "Open an emergency shipping lane to restore those 2 food.",
    cost: 2, impact: { food: -2 }, relief: { food: 2 }
  },
  {
    title: "Drought front",
    description: "Low rainfall cuts every harvest by 4 food this round.",
    proposal: "Pool grain reserves to give every country 5 food.",
    cost: 4, impact: { food: -4 }, relief: { food: 5 }
  },
  {
    title: "Energy price shock",
    description: "Fuel prices cut 4 economy in every country.",
    proposal: "Buy fuel jointly to recover those 4 economy.",
    cost: 4, impact: { economy: -4 }, relief: { economy: 4 }
  },
  {
    title: "Hospital surge",
    description: "Overloaded clinics cost every leader 6 approval.",
    proposal: "Fund emergency medical teams to restore those 6 approval.",
    cost: 4, impact: { approval: -6 }, relief: { approval: 6 }
  },
  {
    title: "Regional floods",
    description: "Flooding costs each country 2 food and 2 economy.",
    proposal: "Fund recovery teams for 2 food and 3 economy per country.",
    cost: 5, impact: { food: -2, economy: -2 }, relief: { food: 2, economy: 3 }
  },
  {
    title: "Trade fair",
    description: "A regional trade fair opens an optional investment opportunity.",
    proposal: "Host a joint trade mission to gain 4 economy per country.",
    cost: 4, impact: {}, relief: { economy: 4 }
  },
  {
    title: "Credit squeeze",
    description: "A regional slowdown costs every country 3 economy.",
    proposal: "Open a mutual credit facility for 3 economy and 1 approval each.",
    cost: 5, impact: { economy: -3 }, relief: { economy: 3, approval: 1 }
  },
  {
    title: "Cost-of-living squeeze",
    description: "Rising prices cost each country 3 food and 3 approval.",
    proposal: "Back a regional food purchase for 3 food and 2 approval each.",
    cost: 3, impact: { food: -3, approval: -3 }, relief: { food: 3, approval: 2 }
  }
] as const satisfies readonly Crisis[];

const foodCrises: readonly Crisis[] = [
  legacyCrises[0], legacyCrises[1], legacyCrises[7],
  {
    title: "Cold-storage failure",
    description: "Broken refrigeration spoils 3 food in every country.",
    proposal: "Lease mobile refrigeration to save 2 food and add 1 economy per country.",
    cost: 2, impact: { food: -3 }, relief: { food: 2, economy: 1 }
  },
  {
    title: "Orchard blight",
    description: "Fruit shortages cost each country 2 food and 2 approval.",
    proposal: "Buy alternative crops to deliver 3 food to each country.",
    cost: 3, impact: { food: -2, approval: -2 }, relief: { food: 3 }
  },
  {
    title: "Fishing grounds close",
    description: "A temporary catch ban costs every country 3 food.",
    proposal: "Supply fishing towns from regional reserves to recover 2 food and gain 2 approval each.",
    cost: 3, impact: { food: -3 }, relief: { food: 2, approval: 2 }
  }
];

const economyCrises: readonly Crisis[] = [
  legacyCrises[2], legacyCrises[4], legacyCrises[6],
  {
    title: "Freight tunnel closure",
    description: "A blocked freight route costs every country 3 economy and 1 food.",
    proposal: "Share rail capacity to recover 2 economy and deliver 2 food per country.",
    cost: 3, impact: { economy: -3, food: -1 }, relief: { economy: 2, food: 2 }
  },
  {
    title: "Insurers pull back",
    description: "Cancelled policies cost every country 3 economy and 2 approval.",
    proposal: "Back a temporary insurance pool to restore 3 economy per country.",
    cost: 3, impact: { economy: -3, approval: -2 }, relief: { economy: 3 }
  },
  {
    title: "Export orders dry up",
    description: "Slower foreign demand costs each country 4 economy.",
    proposal: "Coordinate new export orders to recover 3 economy and gain 1 approval each.",
    cost: 3, impact: { economy: -4 }, relief: { economy: 3, approval: 1 }
  }
];

const publicServicesCrises: readonly Crisis[] = [
  legacyCrises[3],
  {
    title: "Transit walkouts",
    description: "Cancelled routes cost each country 3 approval and 1 economy.",
    proposal: "Fund wage mediation and replacement routes to add 4 approval each.",
    cost: 3, impact: { approval: -3, economy: -1 }, relief: { approval: 4 }
  },
  {
    title: "Incorrect power bills",
    description: "A wave of billing errors costs each country 4 approval.",
    proposal: "Fund a joint refund office to recover 3 approval and add 1 economy each.",
    cost: 3, impact: { approval: -4 }, relief: { approval: 3, economy: 1 }
  },
  {
    title: "Water service cuts",
    description: "Restricted water service costs each country 4 approval and 1 food.",
    proposal: "Send crews and tankers to recover 3 approval and deliver 2 food each.",
    cost: 4, impact: { approval: -4, food: -1 }, relief: { approval: 3, food: 2 }
  },
  {
    title: "School staffing gap",
    description: "Shortened school days cost every country 3 approval.",
    proposal: "Pay for a regional substitute pool to recover 3 approval and gain 2 economy each.",
    cost: 4, impact: { approval: -3 }, relief: { approval: 3, economy: 2 }
  },
  {
    title: "Housing waitlists lengthen",
    description: "Delayed housing applications cost every country 4 approval.",
    proposal: "Open a shared inspection service to restore 4 approval in each country.",
    cost: 3, impact: { approval: -4 }, relief: { approval: 4 }
  }
];

const opportunityCrises: readonly Crisis[] = [
  legacyCrises[5],
  {
    title: "Renewable power auction",
    description: "Suppliers are taking bids for a new regional power grid. Keeping current contracts has no immediate effect.",
    proposal: "Bid together to add 4 economy and 1 approval per country.",
    cost: 5, impact: {}, relief: { economy: 4, approval: 1 }
  },
  {
    title: "Exceptional harvest",
    description: "A bumper crop gives every country 2 extra food.",
    proposal: "Use 2 food per country for a surplus export and school meals program that earns 2 economy and 2 approval each.",
    cost: 3, impact: { food: 2 }, relief: { food: -2, economy: 2, approval: 2 }
  },
  {
    title: "A new ferry route",
    description: "Damage to the old ferry terminals costs each country 1 economy and 1 food.",
    proposal: "Co-fund new terminals to earn 3 economy and 1 approval per country.",
    cost: 4, impact: { economy: -1, food: -1 }, relief: { economy: 3, approval: 1 }
  },
  {
    title: "Festival bids open",
    description: "Unclear plans for a regional arts festival cost each country 2 approval.",
    proposal: "Make a joint hosting bid to gain 4 approval and 1 economy per country.",
    cost: 4, impact: { approval: -2 }, relief: { approval: 4, economy: 1 }
  },
  {
    title: "Reservoir works tender",
    description: "Falling reserves cost every country 1 food and 1 approval.",
    proposal: "Co-fund longer-term reservoir improvements to earn 2 food and 1 economy per country this round.",
    cost: 4, impact: { food: -1, approval: -1 }, relief: { food: 2, economy: 1 }
  }
];

const groups = [foodCrises, economyCrises, publicServicesCrises, opportunityCrises];
export const CRISIS_COUNT = groups.reduce((total, group) => total + group.length, 0);

function seededPicker(seed: string) {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 16777619);
  }
  let value = hash || 1;
  return (length: number) => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) % length;
  };
}

function shuffle<T>(items: readonly T[], pick: (length: number) => number) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = pick(index + 1);
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

function schedule(seed: string) {
  const pick = seededPicker(seed);
  const decks = groups.map(group => shuffle(group, pick));
  const groupIds = groups.map((_, index) => index);
  const firstHalf = shuffle(groupIds, pick);
  const secondHalf = shuffle(groupIds, pick);

  // Give both halves a mix of pressures and keep their boundary varied as well.
  if (firstHalf.at(-1) === secondHalf[0]) {
    [secondHalf[0], secondHalf[1]] = [secondHalf[1]!, secondHalf[0]!];
  }
  return [...firstHalf, ...secondHalf].map(index => decks[index]!.pop()!);
}

export function getCrisis(round: number, seed?: string): Crisis {
  const list = seed === undefined ? legacyCrises : schedule(seed);
  return list[round - 1] ?? list[0]!;
}
