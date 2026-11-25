/**
 * L0: keyword hints. Looks for known Russian and Kazakh words and suggests event TYPES only: no
 * severity, no numbers, no text of its own. A person always chooses and confirms. Pure, no I/O.
 *
 * Suggesting nothing is fine; suggesting a problem the person denied ("очереди не было") is not, so a
 * clause that denies the problem or calls it fine gives no hint.
 */
import type { EventType } from "@/domain/types";
import { numbersInText } from "./numbers-in-text";

type Rule = {
  type: EventType;
  /** Beginnings of words or phrases. A trailing space means the whole word. */
  starts: readonly string[];
  /** Phrases that already contain their denial ("не пускают"); they always count. */
  phrases?: readonly string[];
  /** "нет туалета" is a problem, "нет очереди" is not. */
  denial: "cancels" | "confirms";
  /** The place is fine; gives no hint unless the clause denies it ("не работает"). */
  fine: readonly string[];
  /** A clause about one of these is not about this rule: "туалет закрыт" is not a closed place. */
  unless?: readonly EventType[];
};

const DENIAL = [
  "нет ", "нету ", "не ", "ни ", "без ", "никак", "никого", "негде",
  "жоқ", "емес", "болмады", "болмай", "істемейді", "істемей",
] as const;

const RULES: readonly Rule[] = [
  {
    type: "toilet",
    starts: ["туалет", "уборная", "уборной", "уборную", "санузел", "санузл", "биотуалет", "дәретхана", "әжетхана"],
    denial: "confirms",
    fine: ["чист", "работа", "открыт", "в порядке", "нормальн", "есть ", "таза ", "ашық", "жұмыс істе", "жақсы", "бар "],
  },
  {
    type: "parking",
    starts: [
      "парков", "паркинг", "стоянк", "припарков", "негде встать", "негде поставить",
      "тұрақ ", "тұрағ", "тұрақта ", "тұраққа ", "тұрақтан ", "автотұрақ", "көліктұрақ", "көлік қоятын", "машина қоятын",
    ],
    denial: "confirms",
    fine: ["свободн", "пустая", "пустой", "пусто ", "много мест", "мест много", "места есть", "бос ", "орын көп", "орын бар"],
  },
  {
    type: "crowd",
    starts: [
      "очеред", "толп", "толкуч", "народу", "много народ", "много люд", "людей много", "людно", "битком", "пробк", "переполнен",
      "кезек", "адам көп", "көп адам", "адамдар көп", "халық көп", "толып кет", "лық тол", "кептеліс",
    ],
    phrases: ["не протолк"],
    denial: "cancels",
    fine: ["мало люд", "мало народ", "никого", "адам аз", "бос "],
    unless: ["parking", "toilet"],
  },
  {
    type: "closure",
    starts: [
      "закрыт", "закрыл", "закрыва", "перекрыт", "перекрыл", "проезд запрещ", "жабық", "жабыл", "жауып таст", "жауып қой",
    ],
    phrases: [
      "не пуска", "не пусти", "нет проезда", "проезда нет", "не проехать", "не проедешь", "не откры",
      "кіргізбе", "өткізбе", "жүруге болмайды", "өтуге болмайды", "жол жоқ",
    ],
    denial: "cancels",
    fine: ["уже откры", "снова откры", "открыли ", "открыт", "ашық", "ашылды", "ашылған"],
    unless: ["toilet", "parking", "other"],
  },
  {
    type: "price",
    starts: ["цена", "цены", "цену", "цене", "ценник", "дорого ", "дороже", "дороговат", "подорож", "платн", "баға", "қымбат", "ақылы "],
    denial: "cancels",
    fine: ["бесплатн", "недорог", "тегін"],
  },
  {
    type: "weather",
    starts: [
      "дожд", "ливень", "ливн", "снег", "гроза", "грозы", "грозу", "ветер", "ветра", "туман", "град ", "гололед", "метел", "буран", "мороз", "лавин", "непогод", "холодно",
      "жаңбыр", "қар ", "қар жау", "жел ", "жел соғ", "дауыл", "тұман", "боран", "бұршақ", "көктайғақ", "аяз", "суық ", "найзағай",
    ],
    denial: "cancels",
    fine: [],
  },
  {
    type: "waste",
    starts: ["мусор", "свалк", "помойк", "грязн", "окурк", "бутылк", "қоқыс", "лас ", "ластан"],
    denial: "cancels",
    fine: ["чисто", "убрали", "убрано", "таза ", "тазала"],
    unless: ["toilet"],
  },
  {
    type: "other",
    starts: [
      "кафе ", "магазин", "заправк", "касса", "кассу", "связи ", "связь", "интернет", "собак", "яма ", "ямы", "дорога разбит", "размыл", "камнепад", "обвал", "ремонт",
      "дүкен", "асхана", "байланыс", "жанармай", "шұңқыр", "жол бұзыл", "жөнде", "ит көп",
    ],
    denial: "confirms",
    fine: ["работа", "открыт", "есть ", "хорош", "отличн", "ашық", "жұмыс істе", "жақсы", "бар "],
  },
];

/** "ё" is folded, everything but letters, digits and ₸ becomes a space; padded so starts can be found. */
function clauses(text: string): string[] {
  return text
    .toLowerCase()
    .replaceAll("ё", "е")
    .split(/[.!?…;,:\n()]+|\sно\s|\sзато\s|\sбірақ\s/u)
    .map((part) => ` ${part.replace(/[^\p{L}\p{N}₸]+/gu, " ").trim()} `)
    .filter((part) => part.trim() !== "");
}

function position(clause: string, starts: readonly string[]): number {
  let first = -1;
  for (const start of starts) {
    const at = clause.indexOf(` ${start}`);
    if (at !== -1 && (first === -1 || at < first)) first = at;
  }
  return first;
}

function contains(clause: string, starts: readonly string[]): boolean {
  return position(clause, starts) !== -1;
}

type Found = { type: EventType; at: number };

function typesInClause(clause: string): EventType[] {
  const topics = new Map<EventType, number>();
  for (const rule of RULES) {
    const at = position(clause, [...rule.starts, ...(rule.phrases ?? [])]);
    if (at !== -1) topics.set(rule.type, at);
  }
  // Decimal commas are split away here, which can only lose a hint.
  if (!topics.has("price") && numbersInText(clause).some((m) => m.unit === "kzt")) topics.set("price", clause.length);

  const denied = contains(clause, DENIAL);
  const found: Found[] = [];
  for (const rule of RULES) {
    const at = topics.get(rule.type);
    if (at === undefined) continue;
    if (rule.unless?.some((type) => topics.has(type))) continue;
    if (!contains(clause, rule.phrases ?? [])) {
      if (rule.denial === "cancels" && denied) continue;
      if (contains(clause, rule.fine) && !(denied && rule.denial === "confirms")) continue;
    }
    found.push({ type: rule.type, at });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.type);
}

/** Event types the words of the report hint at, in the order they appear, without repeats. */
export function suggestTypes(text: string): EventType[] {
  return [...new Set(clauses(text).flatMap(typesInClause))];
}
