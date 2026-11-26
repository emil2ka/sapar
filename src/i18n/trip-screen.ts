import { defineMessages } from "./messages";

const ruPlural = new Intl.PluralRules("ru-RU");

function ruMinutes(n: number): string {
  const form = ruPlural.select(n);
  return form === "one" ? "минута" : form === "few" ? "минуты" : "минут";
}

/** The immersive top of a trip: the one number, its line above and the plate under it. */
export const tripScreenMessages = defineMessages(
  {
    dayOf: (day: number, days: number) => `День ${day} из ${days}`,
    leaveFrom: (from: string) => `Выехать ${from} до`,
    leavePlace: (place: string) => `${place}: выехать до`,
    tomorrowFrom: (from: string) => `Завтра выехать ${from} до`,
    tomorrowPlace: (place: string) => `Завтра, ${place}: выехать до`,
    reserve: (duration: string) => `В запасе ${duration}`,
    minutes: (n: number) => `${n} ${ruMinutes(n)}`,
    noReserve: "Запаса нет",
    late: "Сегодня уже не успеть",
    lateHint: "Откройте план Б",
    finished: "Поездка завершена",
    nothingToDrive: "Сегодня ехать больше некуда",
    unknownRoad: "Дорога дальше неизвестна",
    sunrise: "восход",
    sunset: (clock: string) => `закат ${clock}`,
    arcLabel: (now: string, sunset: string, arrival: string | null) =>
      `Сейчас ${now}, закат в ${sunset}${arrival ? `, конец дня в ${arrival}` : ""}`,
    darkMinutes: (minutes: number) => `${minutes} мин темно`,
    overnight: (place: string) => `${place}, ночлег`,
    leave: "Выезжаю",
    arrived: "Приехали",
    planB: "План Б",
    more: "Вся поездка",
    less: "Свернуть",
    sheetLabel: "Поездка",
    restTitle: "Подробно",
    mapTitle: "Карта",
    onTheWay: (day: number, days: number) => `Вы в пути, день ${day} из ${days}`,
  },
  {
    dayOf: (day: number, days: number) => `${days} күннің ${day}-і`,
    leaveFrom: (from: string) => `${from} шығу уақыты`,
    leavePlace: (place: string) => `${place}: шығу уақыты`,
    tomorrowFrom: (from: string) => `Ертең ${from} шығу уақыты`,
    tomorrowPlace: (place: string) => `Ертең, ${place}: шығу уақыты`,
    reserve: (duration: string) => `Артық уақыт: ${duration}`,
    minutes: (n: number) => `${n} минут`,
    noReserve: "Артық уақыт жоқ",
    late: "Бүгін үлгермейміз",
    lateHint: "Б жоспарын ашыңыз",
    finished: "Сапар аяқталды",
    nothingToDrive: "Бүгін басқа баратын жер жоқ",
    unknownRoad: "Әрі қарайғы жол белгісіз",
    sunrise: "күн шығуы",
    sunset: (clock: string) => `күн батуы ${clock}`,
    arcLabel: (now: string, sunset: string, arrival: string | null) =>
      `Қазір ${now}, күн ${sunset} батады${arrival ? `, күн соңы ${arrival}` : ""}`,
    darkMinutes: (minutes: number) => `${minutes} мин қараңғыда`,
    overnight: (place: string) => `${place}, түнеу`,
    leave: "Шықтым",
    arrived: "Жеттік",
    planB: "Б жоспары",
    more: "Бүкіл сапар",
    less: "Жию",
    sheetLabel: "Сапар",
    restTitle: "Толығырақ",
    mapTitle: "Карта",
    onTheWay: (day: number, days: number) => `Сапардасыз, ${days} күннің ${day}-і`,
  },
);
