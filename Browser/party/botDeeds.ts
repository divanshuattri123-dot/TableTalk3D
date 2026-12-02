import { isPurchasableTile } from "../src/engine/board";
import type { Tile } from "../src/engine/types";

const HINDI_CONSONANTS = {
  क:"k", ख:"k", ग:"g", घ:"g", ङ:"n", च:"c", छ:"c", ज:"j", झ:"j", ञ:"n",
  ट:"t", ठ:"t", ड:"d", ढ:"d", ण:"n", त:"t", थ:"t", द:"d", ध:"d", न:"n",
  प:"p", फ:"f", ब:"b", भ:"b", म:"m", य:"y", र:"r", ल:"l", व:"v", श:"s",
  ष:"s", स:"s", ह:"h"
} as Record<string, string>;

function consonants(value: string) {
  return [...value.toLowerCase().normalize("NFD")].map(letter => HINDI_CONSONANTS[letter] ?? letter).join("")
    .replace(/ch/g,"c").replace(/ph/g,"f").replace(/sh/g,"s").replace(/th/g,"t")
    .replace(/ck|q/g,"k").replace(/w/g,"v").replace(/[^b-df-hj-np-tv-z]/g,"");
}

export function mentionedDeeds(board: readonly Tile[], question: string) {
  const text = question.toLowerCase();
  const transcribed = /\p{Script=Devanagari}/u.test(text) ? consonants(text) : "";
  return board.filter(isPurchasableTile).filter(place => {
    const names = place.boardLabel ? [place.name, place.boardLabel] : [place.name];
    return names.some(name => {
      if (text.includes(name.toLowerCase())) return true;
      const pattern = consonants(name);
      return pattern.length >= 4 && transcribed.includes(pattern);
    });
  });
}
