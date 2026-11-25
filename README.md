# SAPAR

**Планирует поездку на машине по Алматинской области и перестраивает её, когда что-то идёт не так, даже без интернета.**

Кейс №2 «Путешествие по Казахстану». Команда: Эмиль (интерфейс, APK, карта), Нурлыжан (ядро, данные, API, ИИ).

## Задача и решение

На Чарыне и Кольсае связь слабая, а планы ломаются: дорога закрыта, парковка забита, деньги уходят быстрее. Приложения, которым нужен интернет, в этот момент бесполезны.

SAPAR считает маршрут и бюджет на самом устройстве. Если условия изменились, он пересчитывает остаток пути и показывает «было / стало / почему». Решает человек. ИИ только понимает отзывы людей: дороги, цены и время считает алгоритм.

## Запуск

Нужны Git и Node.js 22 или новее. Ключи не нужны.

```bash
git clone https://github.com/crubn/saparhack.git
cd saparhack
cp .env.example .env
npx --yes pnpm@10.33.2 install
npm run app
```

На Windows вместо `cp` напишите `copy .env.example .env`.

`npm run app` соберёт проект, запустит его и откроет браузер:

- <http://localhost:3000/phone> — приложение в окне размером с телефон;
- <http://localhost:3000> — то же приложение на весь экран. Переключаются кнопкой «Открыть на весь экран» и ссылкой «Вид телефона».

Порт занят: `PORT=3100 npm run app`. Для разработки: `npm run dev`.

## Переменные окружения

Все необязательные. Скопированного `.env.example` достаточно.

| Переменная | Зачем | Если пусто |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | адрес базы общих отзывов | отзывы в памяти сервера до перезапуска |
| `SUPABASE_SERVICE_ROLE_KEY` | запись отзывов, только на сервере | то же |
| `AI_PROVIDER` | `gemini` или `openai` | тип отзыва выбирает человек |
| `AI_API_KEY` | ключ ИИ, только на сервере | то же |
| `AI_MODEL` | имя модели | то же |
| `NEXT_PUBLIC_DEMO_MODE` | `true` включает помеченные демо-события | демо выключено |

## Android

APK собирает GitHub Actions: вкладка Actions → Android APK → `sapar-debug-apk`. Интерфейс и данные региона лежат внутри APK.

Сборка у себя (нужны Android SDK и Java 21):

```bash
npm run apk:sync
cd android
./gradlew assembleDebug
```

## Стек

Next.js 16, React 19, TypeScript, Tailwind 4, Zod, Vitest, Capacitor 8 (Android), Supabase (по желанию). Данные: OpenStreetMap и OSRM.

```text
src/domain/      ядро: маршрут, бюджет, пересчёт; чистый TypeScript без сети
src/app/         страницы и API
src/components/  интерфейс
src/server/      отзывы, облачный ИИ, лимиты
public/packs/    данные региона
android/         обёртка APK
brain/           решения, план и задачи команды
```

## Проверки

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run pack:validate
```

## Что настоящее, а что демо

- **Настоящее:** координаты и дороги (OSM, OSRM), расчёт маршрутов и бюджета, пересчёт. Время в пути — оценка OSRM без пробок и погоды.
- **Допущения:** цены входа, время визитов, топливо, еда и ночлег. В данных они помечены `demo`. Источники: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
- **Не обещаем:** что дорога открыта или безопасна. Отзывы людей не подтверждены официально.

## Состояние

Готовность по задачам: [docs/STATUS.md](docs/STATUS.md). Спецификация: [AGENTS.md](AGENTS.md). План и решения: [brain/README.md](brain/README.md).

Map data © OpenStreetMap contributors, ODbL. Routing by OSRM (BSD-2).
