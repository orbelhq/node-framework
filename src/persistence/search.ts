const MAX_LENGTH = 255;
/** The letters that Unicode does not take apart. */
const LETTERS: ReadonlyMap<string, string> = new Map([
  ["œ", "oe"],
  ["æ", "ae"],
  ["ø", "o"],
  ["ł", "l"],
  ["đ", "d"],
  ["ı", "i"],
  ["ß", "ss"],
]);
const WHOLE_LETTERS = /[œæøłđıß]/g;
const ACCENTS = /\p{Mn}+/gu;
const SIGNS = /[^\p{L}\p{N}]+/gu;
/** No line holds this sign. */
const NOTHING = "!";

/** For the column that `searchable` fills. */
export const Search = {
  /** `"[AND name_search LIKE ?]", Search.contains(input.name)`. */
  contains(text: string | null): string | null {
    if (text === null) {
      return null;
    }

    const plain = plainText(text);

    return plain === "" ? NOTHING : `%${plain}%`;
  },
} as const;

/** Only small letters, digits and spaces: nothing in it has a meaning for LIKE. */
export function plainText(text: string): string {
  const words = text
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(ACCENTS, "")
    .toLowerCase()
    .replaceAll(WHOLE_LETTERS, (letter) => LETTERS.get(letter) ?? letter)
    .replaceAll(SIGNS, " ")
    .trim();

  return Array.from(words).slice(0, MAX_LENGTH).join("").trimEnd();
}
