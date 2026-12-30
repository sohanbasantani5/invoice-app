/** "second", "2nd", "doosra" -> 2; "last" -> -1. */
const WORDS: Record<string, number> = {
  first: 1, "1st": 1, pehla: 1, pahla: 1, pehli: 1, पहला: 1,
  second: 2, "2nd": 2, doosra: 2, dusra: 2, doosri: 2, दूसरा: 2,
  third: 3, "3rd": 3, teesra: 3, tisra: 3, teesri: 3, तीसरा: 3,
  fourth: 4, "4th": 4, chautha: 4, चौथा: 4,
  fifth: 5, "5th": 5, sixth: 6, "6th": 6, seventh: 7, "7th": 7,
  eighth: 8, eleventh: 11, "11th": 11, twelfth: 12, "12th": 12, "8th": 8, ninth: 9, "9th": 9, tenth: 10, "10th": 10,
  last: -1, aakhri: -1, akhri: -1, आखिरी: -1,
};

export const ordinalOf = (word: string): number | null => WORDS[word] ?? null;
export const ORDINAL_PATTERN = Object.keys(WORDS).join("|");

/** Lowercase, no punctuation, no politeness. */
export function plain(spoken: string): string {
  return spoken
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.!?।,'’"]+/g, " ")
    .replace(/\b(please|plz|kindly)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
