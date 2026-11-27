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
    title: "Офлайн и ИИ",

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
    regionOnSite: "Офлайн-копия на сайте пока не подключена.",

    aiTitle: "Офлайн-ИИ",
    aiIntro: "Модель на телефоне превращает отзыв в события без интернета. Решение всегда за вами.",
    aiWithout: "Без модели отзывы тоже работают: разберёт сервер или подскажет словарь.",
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
    reasonWebGpu: "Для модели на iPhone нужна iOS 26 или новее.",
    reasonUnknown: "Модель на этом устройстве недоступна.",
    ram: "Оперативная память",
    free: "Свободно оперативной памяти",
    unknown: "неизвестно",
    size: "Размер модели",
    sizeExpected: (size: string) => `около ${size}, ожидаемый`,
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
    readyBundled: "Модель встроена в приложение: отзывы разбираются на телефоне, без сети тоже.",
    notBundled: "Модель ещё не встроена в эту сборку приложения. Пока типы подсказывает словарь.",
    errorLoad: "Модель не запустилась на этом телефоне. Типы подскажет словарь.",
    errorDownload: "Скачать не удалось. Попробуйте ещё раз.",
    errorRemove: "Удалить не удалось. Попробуйте ещё раз.",

    tryTitle: "Проверить ИИ",
    tryIntroReady: "Напишите любой отзыв или выберите пример: модель на телефоне разберёт его на события. Ничего не отправляется.",
    tryIntroKeywords: "Модели на этом устройстве нет, поэтому ответит словарь. Ничего не отправляется.",
    trySample1: "Парковка забита, ждали минут сорок, туалет закрыт",
    trySample2: "Жол жабық, кезек өте көп, күттік бір сағат",
    trySample3: "Вход подорожал до 3000 тенге, но мусор уже убрали",
    tryLabel: "Текст отзыва",
    tryRun: "Разобрать",
    tryBusy: "Модель думает…",
    tryByModel: (seconds: string) => `Разобрала модель на телефоне за ${seconds} с, без интернета.`,
    tryModelFailed: "Модель не справилась с этим текстом, поэтому ответил словарь.",
    tryByKeywords: "Ответил словарь: только типы, без важности и чисел.",
    tryNothing: "Событий не нашлось.",
    tryResolved: "Уже решено",
    tryWait: (minutes: number) => `ждали ${minutes} мин`,

    licenseTitle: "Лицензия модели",
    licenseBase: "Основа модели — Google Gemma 3 270M, дообученная нами на отзывах о местах.",
    licenseTerms: "Условия использования Gemma",
    licensePolicy: "Запрещённое использование",
  },
  {
    title: "Офлайн және ЖИ",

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
    regionOnSite: "Сайттағы офлайн көшірме әлі қосылмаған.",

    aiTitle: "Офлайн ЖИ",
    aiIntro: "Телефондағы модель пікірді интернетсіз оқиғаларға айналдырады. Шешім әрқашан сізде.",
    aiWithout: "Модельсіз де пікір жұмыс істейді: сервер талдайды немесе сөздік ұсынады.",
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
    reasonWebGpu: "iPhone-да модель үшін iOS 26 немесе жаңасы керек.",
    reasonUnknown: "Бұл құрылғыда модель қолжетімсіз.",
    ram: "Жедел жад",
    free: "Бос жедел жад",
    unknown: "белгісіз",
    size: "Модель көлемі",
    sizeExpected: (size: string) => `шамамен ${size}, күтілетін`,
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
    readyBundled: "Модель қосымшаның ішінде: пікірлер телефонда талданады, желісіз де.",
    notBundled: "Модель бұл нұсқаға әлі салынбаған. Әзірге түрлерді сөздік ұсынады.",
    errorLoad: "Модель бұл телефонда іске қосылмады. Түрлерді сөздік ұсынады.",
    errorDownload: "Жүктеу мүмкін болмады. Қайталап көріңіз.",
    errorRemove: "Өшіру мүмкін болмады. Қайталап көріңіз.",

    tryTitle: "ЖИ-ді тексеру",
    tryIntroReady: "Кез келген пікір жазыңыз немесе мысалды таңдаңыз: телефондағы модель оны оқиғаларға бөледі. Ештеңе жіберілмейді.",
    tryIntroKeywords: "Бұл құрылғыда модель жоқ, сондықтан сөздік жауап береді. Ештеңе жіберілмейді.",
    trySample1: "Парковка забита, ждали минут сорок, туалет закрыт",
    trySample2: "Жол жабық, кезек өте көп, күттік бір сағат",
    trySample3: "Вход подорожал до 3000 тенге, но мусор уже убрали",
    tryLabel: "Пікір мәтіні",
    tryRun: "Талдау",
    tryBusy: "Модель ойлануда…",
    tryByModel: (seconds: string) => `Телефондағы модель ${seconds} с ішінде талдады, интернетсіз.`,
    tryModelFailed: "Модель бұл мәтінді талдай алмады, сондықтан сөздік жауап берді.",
    tryByKeywords: "Сөздік жауап берді: тек түрлері, маңыздылығы мен сандарсыз.",
    tryNothing: "Оқиға табылмады.",
    tryResolved: "Шешілді",
    tryWait: (minutes: number) => `${minutes} мин күттік`,

    licenseTitle: "Модель лицензиясы",
    licenseBase: "Модельдің негізі — Google Gemma 3 270M, біз оны орындар туралы пікірлермен қосымша оқыттық.",
    licenseTerms: "Gemma пайдалану шарттары",
    licensePolicy: "Тыйым салынған пайдалану",
  },
);

export type OfflineAiText = MessageShape<(typeof offlineAiMessages)["ru"]>;
