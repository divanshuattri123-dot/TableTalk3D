export const NATIONS = [
  {
    id: "bellhaven",
    name: "Bellhaven",
    capital: "Crown Quay",
    character: "Port finance",
    description: "Starts with a deep treasury. Its smaller harvest makes food imports valuable.",
    treasury: 37, food: 7, harvest: 5, approval: 55, economy: 50,
    soil: "#526d67", label: [159, 108],
    territory: "M44 126 55 110 70 108 64 96 80 83 85 67 105 64 118 48 134 54 154 44 166 52 184 43 194 58 214 60 211 73 235 69 246 81 246 97 262 99 260 117 279 128 264 140 266 154 248 157 228 151 206 162 186 150 165 160 147 153 128 166 110 159 97 173 79 169 76 150 56 147 48 138 59 133Z M77 52 88 45 99 50 94 58 79 59Z M39 99 48 92 53 101 46 109Z"
  },
  {
    id: "verden-reach",
    name: "Verden Reach",
    capital: "Greenford",
    character: "Grain exporter",
    description: "A reliable grain exporter with a smaller starting treasury.",
    treasury: 28, food: 12, harvest: 7, approval: 55, economy: 50,
    soil: "#5f7458", label: [167, 222],
    territory: "M79 169 97 173 110 159 128 166 147 153 165 160 186 150 206 162 228 151 248 157 266 154 283 166 270 182 283 191 266 206 252 207 251 224 230 234 232 250 209 253 204 271 191 284 175 276 161 291 146 278 125 282 105 262 85 257 85 243 71 238 78 223 60 210 64 197 53 189 73 184Z M98 278 112 279 118 292 107 301 95 293Z"
  },
  {
    id: "sable-coast",
    name: "Sable Coast",
    capital: "Cape Serein",
    character: "Balanced coast",
    description: "Starts with solid finances and a steady harvest, leaving room for either trade or domestic investment.",
    treasury: 34, food: 9, harvest: 6, approval: 55, economy: 50,
    soil: "#646a59", label: [458, 345],
    territory: "M393 277 417 261 432 270 455 264 466 272 488 272 499 287 520 291 516 303 540 314 528 330 514 333 514 347 498 345 505 360 482 357 481 375 466 378 455 388 437 384 434 368 417 364 404 372 397 359 385 348 400 327 385 313 397 303 381 294Z M493 380 510 375 519 385 511 400 496 395Z"
  },
  {
    id: "riverfell",
    name: "Riverfell",
    capital: "Confluence",
    character: "River economy",
    description: "Begins with ample food reserves and a steady domestic harvest.",
    treasury: 31, food: 11, harvest: 6, approval: 55, economy: 50,
    soil: "#4c6969", label: [573, 184],
    territory: "M566 62 585 56 597 64 618 60 626 75 644 80 642 94 658 103 644 111 649 127 633 128 625 143 636 161 624 169 630 185 617 198 641 214 630 227 613 228 604 245 582 241 580 255 600 269 590 284 571 276 560 258 543 249 542 233 524 221 531 205 511 189 520 176 505 167 519 151 516 130 531 119 525 107 543 101 545 84 559 81Z M638 55 652 50 663 57 657 67 643 66Z"
  },
  {
    id: "highmere",
    name: "Highmere",
    capital: "Skybridge",
    character: "Industrial highlands",
    description: "Starts with the strongest economy, offset by lower approval and a harvest that falls short of demand.",
    treasury: 30, food: 8, harvest: 5, approval: 52, economy: 55,
    soil: "#635f60", label: [395, 187],
    territory: "M329 138 347 131 351 119 369 122 383 112 404 118 414 110 429 127 447 124 442 141 461 153 459 169 473 181 461 199 443 201 440 218 419 224 408 244 392 233 381 242 365 233 356 240 342 223 325 225 310 211 318 201 303 192 309 175 299 161 310 149Z"
  },
  {
    id: "sunward",
    name: "Sunward",
    capital: "Aurelia",
    character: "Fertile lowlands",
    description: "Brings a strong food surplus and a smaller treasury. Its developing economy needs investment.",
    treasury: 25, food: 16, harvest: 8, approval: 55, economy: 47,
    soil: "#72654f", label: [316, 327],
    territory: "M228 318 232 305 252 299 250 283 269 281 281 268 294 274 309 262 319 271 335 260 341 272 360 268 374 280 393 277 381 294 397 303 385 313 400 327 385 348 397 359 383 373 363 371 361 383 342 391 324 384 316 395 299 385 291 372 278 378 270 364 249 365 247 353 232 349 237 337 220 332Z"
  },
  {
    id: "frostholm",
    name: "Frostholm",
    capital: "Northwatch",
    character: "High public trust",
    description: "Enters office with strong public approval and cash reserves. Food supply needs early attention.",
    treasury: 34, food: 9, harvest: 4, approval: 60, economy: 47,
    soil: "#576d79", label: [366, 73],
    territory: "M299 54 312 44 326 47 335 35 355 38 367 27 391 30 397 40 418 37 425 52 436 54 438 72 426 77 433 90 412 93 406 104 389 98 378 109 366 103 354 110 344 98 325 98 322 85 304 80 308 68 292 65Z M442 39 454 35 462 42 453 48 445 47Z"
  },
  {
    id: "pearl-isles",
    name: "Pearl Isles",
    capital: "Mirrortide",
    character: "Commercial islands",
    description: "Starts with a modest economic edge and a balanced harvest, but lower public approval.",
    treasury: 32, food: 10, harvest: 6, approval: 52, economy: 53,
    soil: "#6c5f63", label: [660, 302],
    territory: "M660 248 673 243 684 253 700 255 701 271 719 278 711 290 714 305 696 304 689 322 673 317 660 330 646 324 632 330 628 315 613 308 621 292 608 284 617 269 632 266 641 251Z M721 317 733 314 740 324 733 337 721 333Z M663 355 678 342 690 349 689 367 676 372 662 365Z M704 225 717 223 723 232 717 240 704 234Z"
  }
] as const;

export type NationId = (typeof NATIONS)[number]["id"];

export function getNation(id: string) {
  return NATIONS.find(nation => nation.id === id);
}
