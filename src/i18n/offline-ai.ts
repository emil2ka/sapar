import { defineMessages, type Locale, type MessageShape } from "./messages";

const whole = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** Local until `format.ts` has sizes and dates; the units are the same in Russian and Kazakh. */
export function formatMegabytes(mb: number): string {
  return mb >= 1024 ? `${oneDecimal.format(mb / 1024)} ГБ` : `${whole.format(mb)} МБ`;
}

export function formatPackDate(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "kk" ? "kk-KZ" : "ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Almaty",
  }).format(new Date(iso));
}

/** Wording the Gemma Terms of Use require when the model is distributed; it is not translated. */
export const GEMMA_NOTICE = "Gemma is provided under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms";
export const GEMMA_TERMS_URL = "https://ai.google.dev/gemma/terms";
export const GEMMA_POLICY_URL = "https://ai.google.dev/gemma/prohibited_use_policy";

/** Expected, not measured: the official int8 build of the base model is 304 MB (brain/tasks/GEMMA_FINETUNE.md). */
export const EXPECTED_MODEL_MB = 300;

export const offlineAiMessages = defineMessages(
  {
    title: "Офлайн-данные",

    regionTitle: "Данные региона",
    regionLoading: "Проверяем данные региона…",
    regionError: "Данные региона не открылись.",
    regionOffline: "Сети нет, а офлайн-копии на этом устройстве ещё нет.",
    retry: "Попробовать ещё раз",
    regionReady: "Алматы и Алматинская область",
    regionVersion: "Версия",
    regionDate: "Собраны",
    regionPlaces: "Мест",
    regionRoads: "Участков дорог",
    regionInApp: "Данные лежат внутри приложения и открываются без сети.",
    regionOnSite:
      "На сайте офлайн-копия ещё не подключена: без сети данные могут не открыться. Скачивание, проверка и удаление появятся вместе с хранилищем телефона.",

    aiTitle: "Офлайн-ИИ",
    aiIntro:
      "Модель на телефоне превращает текст отзыва в события без интернета. Маршрут, цены и советы она не создаёт, а результат всегда проверяете вы.",
    aiWithout: "Без модели отзывы тоже работают: при связи текст разбирает сервер, без связи типы подсказывает словарь, а решаете вы.",
    aiChecking: "Проверяем телефон…",
    aiStatusError: "Модуль модели не ответил.",
    aiState: "Состояние",
    stateUnsupported: "недоступна",
    stateAbsent: "не скачана",
    stateDownloading: "скачивается",
    stateReady: "готова",
    stateFailed: "ошибка",
    reasonWebsite: "На сайте модель не работает: ей нужен телефон с Android и приложение SAPAR.",
    reasonIphone: "На iPhone и iPad модель не работает, только на Android.",
    reasonPlugin: "В этой сборке приложения модуль модели ещё не подключён.",
    reasonDevice: "Этот телефон не подходит: нужен 64-разрядный процессор (arm64) и достаточно памяти.",
    reasonUnknown: "Модель на этом устройстве недоступна.",
    ram: "Оперативная память",
    free: "Свободно на телефоне",
    unknown: "неизвестно",
    size: "Размер модели",
    sizeExpected: (size: string) => `около ${size}, ожидаемый`,
    lowSpace: "Свободного места может не хватить.",
    download: "Скачать модель",
    downloadAgain: "Скачать заново",
    downloadHint: "Файл большой, лучше скачивать по Wi-Fi.",
    progress: (done: string, total: string, percent: number) => `${done} из ${total}, ${percent} %`,
    progressUnknown: (done: string) => `Скачано ${done}`,
    progressLabel: "Загрузка модели",
    remove: "Удалить модель",
    removeQuestion: "Удалить модель с телефона?",
    removeConfirm: "Удалить",
    keep: "Оставить",
    removing: "Удаляем…",
    readyHint: "Отзывы разбираются на телефоне, без сети тоже.",
    errorDownload: "Скачать не удалось. Попробуйте ещё раз.",
    errorRemove: "Удалить не удалось. Попробуйте ещё раз.",

    licenseTitle: "Лицензия модели",
    licenseBase: "Основа модели — Google Gemma 3 270M. Перед выпуском мы её изменяем: дообучаем на отзывах о местах.",
    licenseTerms: "Условия использования Gemma",
    licensePolicy: "Запрещённое использование",
  },
  {
    title: "Офлайн деректер",

    regionTitle: "Аймақ деректері",
    regionLoading: "Аймақ деректері тексерілуде…",
    regionError: "Аймақ деректері ашылмады.",
    regionOffline: "Желі жоқ, бұл құрылғыда офлайн көшірме әлі жоқ.",
    retry: "Қайталап көру",
    regionReady: "Алматы және Алматы облысы",
    regionVersion: "Нұсқасы",
    regionDate: "Жиналған күні",
    regionPlaces: "Орын саны",
    regionRoads: "Жол бөліктері",
    regionInApp: "Деректер қолданбаның ішінде, желісіз де ашылады.",
    regionOnSite:
      "Сайтта офлайн көшірме әлі қосылмаған: желісіз деректер ашылмауы мүмкін. Жүктеу, тексеру және өшіру телефон қоймасымен бірге шығады.",

    aiTitle: "Офлайн ЖИ",
    aiIntro:
      "Телефондағы модель пікір мәтінін интернетсіз оқиғаларға айналдырады. Маршрутты, бағаны және кеңесті ол жасамайды, нәтижені әрқашан өзіңіз тексересіз.",
    aiWithout: "Модельсіз де пікір жұмыс істейді: желі болса мәтінді сервер талдайды, желі болмаса түрлерін сөздік ұсынады, ал шешімді сіз қабылдайсыз.",
    aiChecking: "Телефон тексерілуде…",
    aiStatusError: "Модель модулі жауап бермеді.",
    aiState: "Күйі",
    stateUnsupported: "қолжетімсіз",
    stateAbsent: "жүктелмеген",
    stateDownloading: "жүктелуде",
    stateReady: "дайын",
    stateFailed: "қате",
    reasonWebsite: "Сайтта модель жұмыс істемейді: оған Android телефоны мен SAPAR қолданбасы керек.",
    reasonIphone: "iPhone мен iPad-та модель жұмыс істемейді, тек Android-та.",
    reasonPlugin: "Қолданбаның бұл нұсқасында модель модулі әлі қосылмаған.",
    reasonDevice: "Бұл телефон жарамайды: 64 разрядты процессор (arm64) және жеткілікті жад керек.",
    reasonUnknown: "Бұл құрылғыда модель қолжетімсіз.",
    ram: "Жедел жад",
    free: "Телефондағы бос орын",
    unknown: "белгісіз",
    size: "Модель көлемі",
    sizeExpected: (size: string) => `шамамен ${size}, күтілетін`,
    lowSpace: "Бос орын жетпеуі мүмкін.",
    download: "Модельді жүктеу",
    downloadAgain: "Қайта жүктеу",
    downloadHint: "Файл үлкен, Wi-Fi арқылы жүктеген дұрыс.",
    progress: (done: string, total: string, percent: number) => `${total} ішінен ${done}, ${percent} %`,
    progressUnknown: (done: string) => `Жүктелді: ${done}`,
    progressLabel: "Модельді жүктеу барысы",
    remove: "Модельді өшіру",
    removeQuestion: "Модель телефоннан өшірілсін бе?",
    removeConfirm: "Өшіру",
    keep: "Қалдыру",
    removing: "Өшірілуде…",
    readyHint: "Пікірлер телефонда талданады, желісіз де.",
    errorDownload: "Жүктеу мүмкін болмады. Қайталап көріңіз.",
    errorRemove: "Өшіру мүмкін болмады. Қайталап көріңіз.",

    licenseTitle: "Модель лицензиясы",
    licenseBase: "Модельдің негізі — Google Gemma 3 270M. Шығар алдында ол өзгертіледі: орындар туралы пікірлермен қосымша оқытылады.",
    licenseTerms: "Gemma пайдалану шарттары",
    licensePolicy: "Тыйым салынған пайдалану",
  },
);

export type OfflineAiText = MessageShape<(typeof offlineAiMessages)["ru"]>;
