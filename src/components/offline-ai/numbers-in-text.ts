/**
 * Numbers a person wrote in a report: digits or words, Russian and Kazakh. Pure, no I/O.
 *
 * Used to reject numbers a model made up: a wait or a price counts only when the same number is in
 * the text. Hours become minutes. A number with an explicit unit counts only for that unit, so
 * "2000 тенге" can never confirm a wait of 2000 minutes.
 *
 * B: pure module, can move to `src/domain/` together with `report-output.ts` and `keywords.ts`.
 */

export type NumberUnit = "minutes" | "kzt" | "other";
/** `unit: null` means the person gave no unit. */
export type NumberMention = { value: number; unit: NumberUnit | null };

type Token =
  | { kind: "number"; value: number; start: number; end: number }
  | { kind: "word"; text: string; start: number; end: number }
  /** A clock time, a date or anything else with digits that is not a quantity. */
  | { kind: "skip"; text: string; start: number; end: number }
  | { kind: "mark"; text: string; start: number; end: number };

const RU_NUMBERS: Record<string, number> = {
  один: 1, одна: 1, одну: 1, одного: 1, одной: 1,
  два: 2, две: 2, двух: 2,
  три: 3, трех: 3,
  четыре: 4, четырех: 4,
  пять: 5, пяти: 5,
  шесть: 6, шести: 6,
  семь: 7, семи: 7,
  восемь: 8, восьми: 8,
  девять: 9, девяти: 9,
  десять: 10, десяти: 10,
  одиннадцать: 11, одиннадцати: 11,
  двенадцать: 12, двенадцати: 12,
  тринадцать: 13, тринадцати: 13,
  четырнадцать: 14, четырнадцати: 14,
  пятнадцать: 15, пятнадцати: 15,
  шестнадцать: 16, шестнадцати: 16,
  семнадцать: 17, семнадцати: 17,
  восемнадцать: 18, восемнадцати: 18,
  девятнадцать: 19, девятнадцати: 19,
  двадцать: 20, двадцати: 20,
  тридцать: 30, тридцати: 30,
  сорок: 40, сорока: 40,
  пятьдесят: 50, пятидесяти: 50,
  шестьдесят: 60, шестидесяти: 60,
  семьдесят: 70, семидесяти: 70,
  восемьдесят: 80, восьмидесяти: 80,
  девяносто: 90, девяноста: 90,
  сто: 100, ста: 100,
  двести: 200, двухсот: 200,
  триста: 300, трехсот: 300,
  четыреста: 400, четырехсот: 400,
  пятьсот: 500, пятисот: 500,
  шестьсот: 600, шестисот: 600,
  семьсот: 700, семисот: 700,
  восемьсот: 800, восьмисот: 800,
  девятьсот: 900, девятисот: 900,
};

const KK_NUMBERS: Record<string, number> = {
  бір: 1, екі: 2, үш: 3, төрт: 4, бес: 5, алты: 6, жеті: 7, сегіз: 8, тоғыз: 9, он: 10,
  жиырма: 20, отыз: 30, қырық: 40, елу: 50, алпыс: 60, жетпіс: 70, сексен: 80, тоқсан: 90,
};

const NUMBERS = new Map([...Object.entries(RU_NUMBERS), ...Object.entries(KK_NUMBERS)]);

/** Parts of one: they end the number they belong to. */
const FRACTIONS = new Map<string, number>([
  ["полтора", 1.5], ["полторы", 1.5], ["полутора", 1.5],
  ["пол", 0.5], ["жарты", 0.5], ["четверть", 0.25], ["четверти", 0.25],
]);

const KK_CASE = /^(.{2,}?)(?:дай|дей|тай|тей|ға|ге|қа|ке|дан|ден|тан|тен|нан|нен)$/u;
/** Words that look like a numeral with a case ending but mean something else ("together", "such"). */
const KK_NO_CASE = new Set(["бір", "он"]);

const THOUSAND_ALONE = new Set(["тысяча", "тысячу", "тыща", "тыщу", "мың"]);
const THOUSAND = new Set([...THOUSAND_ALONE, "тысячи", "тысяч", "тыс", "тыщи", "тыщ", "мыңға", "мыңдай", "мыңнан"]);
const HALF_HOUR = new Set(["полчаса", "получаса", "полчасика"]);

const HOUR = /^(?:ч|час|часа|часов|часик|часика|часиков|сағат|сағаттай|сағатқа|сағаттан|сағатты)$/u;
const HOUR_ALONE = /^(?:час|часик|сағат|сағаттай|сағатқа|сағаттан)$/u;
const MINUTE = /^(?:мин|минут\p{L}{0,6})$/u;
const MONEY = /^(?:тг|тнг|тенге|теңге\p{L}{0,6}|kzt)$/u;
const OTHER = /^(?:км|м|метр\p{L}{0,4}|километр\p{L}{0,4}|человек\p{L}{0,3}|чел|адам\p{L}{0,4}|машин\p{L}{0,3}|көлік\p{L}{0,4}|градус\p{L}{0,4}|раз|лет|год\p{L}{0,3}|день|дня|дней|күн\p{L}{0,3}|шт)$/u;

type Unit = "hours" | NumberUnit;

function unitOf(token: Token | undefined): Unit | null {
  if (token === undefined) return null;
  if (token.kind === "mark") return token.text === "₸" ? "kzt" : token.text === "%" || token.text === "°" ? "other" : null;
  if (token.kind !== "word") return null;
  if (HOUR.test(token.text)) return "hours";
  if (MINUTE.test(token.text)) return "minutes";
  if (MONEY.test(token.text)) return "kzt";
  return OTHER.test(token.text) ? "other" : null;
}

function readDigits(text: string): number | null {
  if (/^\d{1,3}(?:[.,]\d{3})+$/.test(text)) return Number(text.replace(/[.,]/g, ""));
  if (/^\d{1,9}$/.test(text)) return Number(text);
  if (/^\d{1,9}[.,]\d{1,2}$/.test(text)) return Number(text.replace(",", "."));
  return null;
}

function tokenize(text: string): Token[] {
  const source = text.toLowerCase().replaceAll("ё", "е");
  const tokens: Token[] = [];
  for (const match of source.matchAll(/\d+(?:[.,:]\d+)*|\p{L}+|\S/gu)) {
    const piece = match[0];
    const start = match.index;
    const end = start + piece.length;
    if (/^\d/.test(piece)) {
      const value = readDigits(piece);
      tokens.push(value === null ? { kind: "skip", text: piece, start, end } : { kind: "number", value, start, end });
    } else if (/^\p{L}/u.test(piece)) {
      tokens.push({ kind: "word", text: piece, start, end });
    } else {
      tokens.push({ kind: "mark", text: piece, start, end });
    }
  }
  return joinDigitGroups(tokens, source);
}

/** "2 000" is one number: a 1–3 digit group, a single space, then exactly three digits. */
function joinDigitGroups(tokens: readonly Token[], source: string): Token[] {
  const joined: Token[] = [];
  for (const token of tokens) {
    const last = joined.at(-1);
    if (
      last?.kind === "number" &&
      token.kind === "number" &&
      token.start - last.end === 1 &&
      /^\d{1,3}(?:\s\d{3})*$/u.test(source.slice(last.start, last.end)) &&
      /^\d{3}$/.test(source.slice(token.start, token.end))
    ) {
      joined[joined.length - 1] = { kind: "number", value: last.value * 1000 + token.value, start: last.start, end: token.end };
    } else {
      joined.push(token);
    }
  }
  return joined;
}

function wordValue(word: string): number | undefined {
  const exact = NUMBERS.get(word);
  if (exact !== undefined) return exact;
  const stem = KK_CASE.exec(word)?.[1];
  if (stem === undefined || KK_NO_CASE.has(stem)) return undefined;
  return KK_NUMBERS[stem];
}

function isHundredKk(word: string): boolean {
  return word === "жүз" || word === "жүздей" || word === "жүзге";
}

type ReadNumber = { value: number; next: number };

/** Reads one number starting exactly at `start`, e.g. "две с половиной тысячи", "2 тыс 500", "бес жүз". */
function readNumber(tokens: readonly Token[], start: number): ReadNumber | null {
  let thousands: number | null = null;
  let current: number | null = null;
  /** The next word must be smaller than this: "сорок пять" is 45, "сорок пятьдесят" is two numbers. */
  let room = 1000;
  let j = start;

  for (; j < tokens.length; j += 1) {
    const token = tokens[j];
    if (token.kind === "number") {
      if (current !== null || (thousands !== null && token.value >= 1000)) break;
      current = token.value;
      room = 0;
      continue;
    }
    if (token.kind !== "word") break;
    const word = token.text;

    const previous = tokens[j - 1];
    const glued = previous?.kind === "number" && previous.end === token.start;
    if (THOUSAND.has(word) || ((word === "к" || word === "k") && glued && current !== null)) {
      if (thousands !== null || (current === null && !THOUSAND_ALONE.has(word))) break;
      thousands = (current ?? 1) * 1000;
      current = null;
      room = 1000;
      continue;
    }
    if (isHundredKk(word)) {
      if (current === null && room >= 1000) current = 100;
      else if (current !== null && Number.isInteger(current) && current >= 1 && current <= 9) current *= 100;
      else break;
      room = 100;
      continue;
    }
    const next = tokens[j + 1];
    if (current !== null && word === "с" && next?.kind === "word" && next.text === "половиной") {
      current += 0.5;
      room = 0;
      j += 1;
      continue;
    }
    if (word === "жарым") {
      if (current === null && thousands !== null) break;
      current = (current ?? 0) + 0.5;
      room = 0;
      continue;
    }
    const fraction = FRACTIONS.get(word);
    if (fraction !== undefined) {
      if (current !== null) break;
      current = fraction;
      room = 0;
      continue;
    }
    const value = wordValue(word);
    if (value === undefined || value >= room) break;
    current = (current ?? 0) + value;
    room = value >= 100 ? 100 : value >= 20 || value === 10 ? 10 : 0;
  }

  if (thousands === null && current === null) return null;
  return { value: (thousands ?? 0) + (current ?? 0), next: j };
}

/** Minutes after an hour: "час двадцать", "2 часа 15 минут", "сағат жарым". Returns minutes and the next index. */
function readMinutesAfterHour(tokens: readonly Token[], index: number): ReadNumber | null {
  const token = tokens[index];
  if (token?.kind === "word" && token.text === "жарым") return { value: 30, next: index + 1 };
  const from = token?.kind === "word" && token.text === "и" ? index + 1 : index;
  const number = readNumber(tokens, from);
  if (number === null || number.value >= 60) return null;
  const unit = unitOf(tokens[number.next]);
  if (unit === "minutes") return { value: number.value, next: number.next + 1 };
  return unit === null && from === index ? number : null;
}

function isRangeMark(token: Token | undefined): boolean {
  if (token === undefined) return false;
  if (token.kind === "mark") return token.text === "-" || token.text === "–" || token.text === "—";
  return token.kind === "word" && (token.text === "до" || token.text === "или");
}

/** "Кольсай №1": a name, not a quantity. */
function isNumberSign(token: Token | undefined): boolean {
  return token?.kind === "mark" && token.text === "№";
}

export function numbersInText(text: string): NumberMention[] {
  const tokens = tokenize(text);
  const mentions: NumberMention[] = [];
  /** First token that no unit has used yet: "40 минут" must not give its "минут" to the next number. */
  let free = 0;
  let i = 0;

  const pushHours = (hours: number, afterUnit: number) => {
    const base = Math.round(hours * 60);
    mentions.push({ value: base, unit: "minutes" });
    const rest = readMinutesAfterHour(tokens, afterUnit);
    if (rest !== null) {
      mentions.push({ value: Math.round(rest.value), unit: "minutes" });
      mentions.push({ value: base + Math.round(rest.value), unit: "minutes" });
    }
    i = rest?.next ?? afterUnit;
    free = i;
  };

  while (i < tokens.length) {
    const token = tokens[i];
    if (token.kind === "word" && HALF_HOUR.has(token.text)) {
      mentions.push({ value: 30, unit: "minutes" });
      i += 1;
      free = i;
      continue;
    }

    if (token.kind === "word" && HOUR_ALONE.test(token.text)) {
      const next = tokens[i + 1];
      const clock = token.text.startsWith("сағат") && (next?.kind === "skip" || readNumber(tokens, i + 1) !== null);
      if (clock && !(next?.kind === "word" && next.text === "жарым")) {
        // "сағат 5-те" is five o'clock, not a duration.
        i = readNumber(tokens, i + 1)?.next ?? i + 2;
        free = i;
      } else if (next?.kind === "word" && next.text === "пик") {
        i += 2;
        free = i;
      } else {
        pushHours(1, i + 1);
      }
      continue;
    }

    const number = readNumber(tokens, i);
    if (number === null) {
      i += 1;
      continue;
    }
    const unit = unitOf(tokens[number.next]);
    if (unit === "hours") {
      pushHours(number.value, number.next + 1);
      continue;
    }
    if (unit !== null) {
      mentions.push({ value: Math.round(number.value), unit });
      i = number.next + 1;
      free = i;
      continue;
    }
    if (isRangeMark(tokens[number.next])) {
      // "30–40 минут": the first number has the unit of the second.
      const second = readNumber(tokens, number.next + 1);
      const shared = second === null ? null : unitOf(tokens[second.next]);
      if (shared !== null) {
        mentions.push({
          value: Math.round(shared === "hours" ? number.value * 60 : number.value),
          unit: shared === "hours" ? "minutes" : shared,
        });
        i = number.next + 1;
        free = i;
        continue;
      }
    }
    const before = i - 1 >= free ? unitOf(tokens[i - 1]) : null;
    if (before === "hours") {
      mentions.push({ value: Math.round(number.value * 60), unit: "minutes" });
    } else if (Number.isInteger(number.value)) {
      mentions.push({ value: number.value, unit: isNumberSign(tokens[i - 1]) ? "other" : before });
    }
    i = number.next;
  }
  return mentions;
}

/** True when the report itself says this many minutes (digits, words or hours). */
export function isWaitInText(minutes: number, text: string): boolean {
  return numbersInText(text).some((m) => m.value === minutes && (m.unit === "minutes" || m.unit === null));
}

/** True when the report itself names this amount. */
export function isPriceInText(kzt: number, text: string): boolean {
  return numbersInText(text).some((m) => m.value === kzt && (m.unit === "kzt" || m.unit === null));
}
