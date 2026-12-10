import type { GameAction, GameState } from "../engine/types";

const modes = [
  { value: "classic-2025", label: "Classic · Hasbro 2025 · claim rent", compact: "Classic · 2025" },
  { value: "expanding", label: "Expanding India · larger with friends", compact: "Expanding India" },
  { value: "classic", label: "Classic traditional · automatic rent", compact: "Classic traditional" },
  { value: "mayor", label: "Mayor · City Hall Stories", compact: "Mayor Mode" }
];

export default function RulesModeSelect({ game, localId, disabled, onChange, compact = false }: {
  game: Pick<GameState, "mode" | "rulesEdition">;
  localId: string;
  disabled: boolean;
  onChange: (action: GameAction) => void;
  compact?: boolean;
}) {
  const value = game.mode === "classic" && game.rulesEdition === "hasbro-2025" ? "classic-2025" : game.mode ?? "expanding";
  return (
    <select className={compact ? "lobby-rules-select" : "text-input"} aria-label="Rules mode"
      value={value} disabled={disabled} onChange={event => {
        const choice = event.target.value;
        const mode = choice === "expanding" || choice === "mayor" ? choice : "classic";
        onChange({
          type: "SET_MODE",
          playerId: localId,
          mode,
          rulesEdition: choice === "classic-2025" ? "hasbro-2025" : undefined,
          ...(mode === "mayor" && { mayorClassic: true, gangsterEnabled: true, financeEnabled: true })
        });
      }}>
      {modes.map(option => <option key={option.value} value={option.value}>{compact ? option.compact : option.label}</option>)}
    </select>
  );
}
