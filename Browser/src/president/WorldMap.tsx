import { useId } from "react";
import type { CSSProperties } from "react";
import { NATIONS } from "./world";
import type { NationId } from "./world";
import "./WorldMap.css";

type MapSeat = { id: string; name: string; country: string; countryId?: string };
type Relation = "ally" | "sanctioned";

interface WorldMapProps {
  selectedId?: string;
  countries: readonly MapSeat[];
  viewerId: string;
  claiming?: boolean;
  relations?: Readonly<Record<string, Relation>>;
  onSelect: (nationId: NationId) => void;
}

const status = {
  available: "Available",
  occupied: "Occupied",
  own: "Your country",
  ally: "Ally",
  sanctioned: "Sanctioned"
} as const;

export default function WorldMap({ selectedId, countries, viewerId, claiming = true, relations = {}, onSelect }: WorldMapProps) {
  const id = useId();
  const labels = claiming ? status : { ...status, available: "Unclaimed" };
  const nations = NATIONS.map(nation => {
    const seat = countries.find(country => country.countryId === nation.id || country.country === nation.name);
    const relation = seat && (relations[seat.id] ?? relations[nation.id]);
    const state: keyof typeof status = seat?.id === viewerId ? "own" : relation ?? (seat ? "occupied" : "available");
    return { nation, state, seat };
  });

  return <div className="pres-atlas">
    <div className="pres-atlas-frame">
      <svg className="pres-atlas-chart" viewBox="0 0 760 430" aria-hidden="true" focusable="false">
        <defs>
          <pattern id={id + "-ocean"} x="17" y="14" width="55" height="40" patternUnits="userSpaceOnUse">
            <path d="M0 0H55V40" fill="none" stroke="#7cb8bc" strokeOpacity=".2" strokeWidth="1" />
          </pattern>
          <pattern id={id + "-terrain"} width="147" height="79" patternUnits="userSpaceOnUse">
            <path d="M-20 22Q8 31 23 10T58 8T98 16T153 7 M-10 34Q9 43 29 22T65 20T108 26T157 21 M-20 52Q7 56 37 39T72 36T113 42T157 35 M-15 65Q15 73 44 58T87 52T125 59T157 53 M-10 77Q26 86 45 73T96 67T135 73T153 70" />
          </pattern>
          <radialGradient id={id + "-sea-light"} cx=".49" cy=".49" r=".64">
            <stop stopColor="#21404c" />
            <stop offset="1" stopColor="#0b202d" />
          </radialGradient>
        </defs>

        <rect width="760" height="430" fill={`url(#${id}-sea-light)`} />
        <rect x="14" y="12" width="732" height="399" fill={`url(#${id}-ocean)`} stroke="#93b6b6" strokeOpacity=".3" />
        <g className="pres-atlas-shoals">
          <path d="M28 151 35 136 30 115 49 106 53 78 69 55 107 40 150 33 197 31 236 48 265 62 277 91 291 115 296 154 293 190 266 230 248 267 198 299 150 307 99 301 58 266 48 236 39 190Z" />
          <path d="M281 43 304 31 346 19 392 15 430 24 477 34 472 71 451 108 448 118 472 140 492 167 481 208 452 233 432 247 403 256 366 252 319 241 293 220 289 197 284 155 321 116 287 99 280 76Z" />
          <path d="M500 96 535 67 566 43 612 46 648 56 678 90 676 124 656 158 648 197 664 211 657 232 671 235 695 219 724 218 742 238 728 265 742 302 751 331 724 351 704 354 698 379 669 387 645 373 636 345 601 325 595 291 552 280 513 257 495 224 496 183 493 141Z" />
          <path d="M209 303 235 282 263 269 308 251 352 248 392 253 431 255 465 253 503 265 534 288 553 312 543 348 531 373 530 396 506 408 477 402 452 396 417 388 402 387 361 400 318 410 275 392 240 379 214 352 208 329Z" />
        </g>
        <g className="pres-atlas-navigation">
          <path d="M53 357 C117 362 156 347 190 313 M285 84 C270 42 249 36 227 32 M468 231 C494 250 511 255 532 257 M53 167 C27 217 37 288 63 314 M623 344 Q613 379 566 391" />
          <circle cx="190" cy="313" r="3" />
          <circle cx="468" cy="231" r="3" />
          <circle cx="566" cy="391" r="3" />
        </g>
        <g className="pres-atlas-sea-labels" textAnchor="middle">
          <text x="127" y="344">MERIDIAN SEA</text>
          <text x="384" y="255">THE NARROWS</text>
          <text transform="translate(716 167) rotate(-90)">EASTERN CURRENT</text>
        </g>
        <g className="pres-atlas-compass" transform="translate(60 359)">
          <circle r="18" />
          <path d="M0 -17 5 0 0 17 -5 0Z" />
          <path d="M-17 0H17 M0 -17V17" />
          <text x="0" y="-24">N</text>
        </g>

        {nations.map(({ nation, state }) => {
          const selected = nation.id === selectedId;
          const [x, y] = nation.label;
          return <g key={nation.id} className="pres-atlas-land" data-map-status={state} data-selected={selected}
            style={{ "--atlas-soil": nation.soil } as CSSProperties}>
            <path className="pres-atlas-territory" data-territory={nation.id} d={nation.territory} onClick={() => onSelect(nation.id)} />
            <path className="pres-atlas-terrain" d={nation.territory} fill={`url(#${id}-terrain)`} />
            <g className="pres-atlas-label" transform={`translate(${x} ${y})`} pointerEvents="none">
              <path d="M0 -8 4 -4 0 0 -4 -4Z" />
              <text textAnchor="middle" y="17">{nation.name}</text>
            </g>
          </g>;
        })}
      </svg>
    </div>

    <ul className="pres-atlas-legend" aria-label="Map legend">
      {Object.entries(labels).map(([state, label]) => <li key={state} data-map-status={state}><i />{label}</li>)}
    </ul>

    <ul className="pres-atlas-picker" aria-label="Countries">
      {nations.map(({ nation, state, seat }) => <li key={nation.id}>
        <button type="button" aria-label={nation.name} aria-pressed={selectedId === nation.id}
          aria-describedby={`${id}-${nation.id}-status`} data-nation={nation.id} data-map-status={state}
          onClick={() => onSelect(nation.id)}>
          <span className="pres-atlas-mark" aria-hidden="true" />
          <span className="pres-atlas-option"><strong>{nation.name}</strong>
            <small id={`${id}-${nation.id}-status`}>{labels[state]}{seat && state !== "own" ? ` · ${seat.name}` : ""}</small>
          </span>
        </button>
      </li>)}
    </ul>
  </div>;
}
