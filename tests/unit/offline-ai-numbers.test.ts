import { describe, expect, it } from "vitest";
import { isPriceInText, isWaitInText, numbersInText } from "@/components/offline-ai/numbers-in-text";

const minutes = (text: string) => numbersInText(text).filter((m) => m.unit === "minutes").map((m) => m.value);
const money = (text: string) => numbersInText(text).filter((m) => m.unit === "kzt").map((m) => m.value);

describe("numbersInText: time", () => {
  it.each([
    ["ждали 40 минут", 40],
    ["ждали минут сорок", 40],
    ["около сорока минут", 40],
    ["стояли двадцать пять минут", 25],
    ["40мин в очереди", 40],
    ["ждали час", 60],
    ["ждали 2 часа", 120],
    ["часа два стояли", 120],
    ["ждали полтора часа", 90],
    ["часа полтора", 90],
    ["1,5 часа", 90],
    ["два с половиной часа", 150],
    ["полчаса", 30],
    ["пол часа", 30],
    ["четверть часа", 15],
    ["1 час 20 минут", 80],
    ["час двадцать", 80],
    ["час и 20 минут", 80],
    ["2ч 15мин", 135],
    ["қырық минут күттік", 40],
    ["қырықтай минут күттік", 40],
    ["40 минуттай күттік", 40],
    ["он бес минут", 15],
    ["бір сағат күттік", 60],
    ["сағаттай күттік", 60],
    ["сағат жарым күттік", 90],
    ["бір жарым сағат", 90],
    ["екі жарым сағат", 150],
    ["жарты сағат", 30],
    ["1 сағат 20 минут", 80],
  ])("%s → %i minutes", (text, expected) => {
    expect(minutes(text)).toContain(expected);
  });

  it("gives both ends of a range the unit", () => {
    expect(minutes("30–40 минут")).toEqual([30, 40]);
    expect(minutes("от 30 до 40 минут")).toEqual([30, 40]);
  });

  it("does not read clock times, dates and rush hour as durations", () => {
    expect(minutes("сағат 5-те келдік")).toEqual([]);
    expect(numbersInText("приехали в 14:30")).toEqual([]);
    expect(numbersInText("25.11.2026")).toEqual([]);
    expect(minutes("час пик")).toEqual([]);
    expect(minutes("сейчас пусто")).toEqual([]);
  });

  it("does not give one unit to two numbers", () => {
    expect(numbersInText("ждали 40 минут 500 человек")).toEqual([
      { value: 40, unit: "minutes" },
      { value: 500, unit: "other" },
    ]);
  });
});

describe("numbersInText: money", () => {
  it.each([
    ["вход 2000 тенге", 2000],
    ["вход 2 000 ₸", 2000],
    ["вход 2.000тг", 2000],
    ["2 тысячи тенге", 2000],
    ["2к тенге", 2000],
    ["полторы тысячи тенге", 1500],
    ["две с половиной тысячи тенге", 2500],
    ["тысяча двести тенге", 1200],
    ["пятьсот тенге", 500],
    ["екі мың теңге", 2000],
    ["екі мың бес жүз теңге", 2500],
    ["бес жүз теңгеден алды", 500],
    ["жүз елу теңге", 150],
    ["1 500 теңге", 1500],
  ])("%s → %i", (text, expected) => {
    expect(money(text)).toContain(expected);
  });

  it("separates neighbouring numbers", () => {
    expect(numbersInText("сорок пятьдесят").map((m) => m.value)).toEqual([40, 50]);
    expect(numbersInText("сорок пять").map((m) => m.value)).toEqual([45]);
  });

  it("ignores words that only look like numerals", () => {
    expect(numbersInText("бірге бардық, ондай емес")).toEqual([]);
    expect(numbersInText("пол грязный")).toEqual([]);
    expect(numbersInText("несколько тысяч человек").map((m) => m.value)).toEqual([]);
  });
});

describe("number checks", () => {
  it("accepts a wait in minutes or hours and refuses a made-up one", () => {
    expect(isWaitInText(40, "Парковка забита, ждали минут сорок, туалет закрыт")).toBe(true);
    expect(isWaitInText(120, "ждали 2 часа")).toBe(true);
    expect(isWaitInText(30, "Парковка забита, ждали минут сорок")).toBe(false);
    expect(isWaitInText(40, "большая очередь")).toBe(false);
  });

  it("does not accept a price as a wait or a wait as a price", () => {
    expect(isWaitInText(2000, "вход 2000 тенге")).toBe(false);
    expect(isPriceInText(40, "ждали 40 минут")).toBe(false);
    expect(isPriceInText(2000, "вход 2000")).toBe(true);
    expect(isPriceInText(1, "Кольсай №1, красиво")).toBe(false);
  });
});
