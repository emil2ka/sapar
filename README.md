# SAPAR

**Планирует поездку на машине по Алматинской области и перестраивает её, когда что-то идёт не так, даже без интернета.**

Кейс №2 «Путешествие по Казахстану». Команда: Эмиль (интерфейс, APK, карта), Нурлыжан (ядро, данные, API, ИИ).

## Задача и решение

На Чарыне и Кольсае связь слабая, а планы ломаются: дорога закрыта, парковка забита, деньги уходят быстрее. Приложения, которым нужен интернет, в этот момент бесполезны.

SAPAR считает маршрут и бюджет на самом устройстве. Если условия изменились, он пересчитывает остаток пути и показывает «было / стало / почему». Решает человек. ИИ только понимает отзывы людей: дороги, цены и время считает алгоритм.

## Установить

Сайт: <https://saparhack.vercel.app>. Файлы для телефонов: <https://saparhack.vercel.app/download>.

### Android

1. Откройте на телефоне <https://saparhack.vercel.app/download> и нажмите «Скачать APK».
2. Откройте скачанный `SAPAR.apk`. Телефон спросит, можно ли ставить приложения из браузера: «Настройки» → разрешить → назад → «Установить».
3. Иконка SAPAR появится среди приложений. Карта и данные региона уже внутри, интернет для запуска не нужен.

Новый APK ставится поверх старого, поездки сохраняются.

### iPhone: проще всего, через Safari

1. Откройте <https://saparhack.vercel.app> именно в Safari.
2. «Поделиться» (квадрат со стрелкой; в iOS 26 он в меню «•••») → «На экран „Домой“» → «Добавить».
3. SAPAR откроется с экрана «Домой» как приложение, на весь экран.

Так приложению нужен интернет при каждом открытии: офлайн-кэша сайта пока нет. Чтобы на iPhone всё работало в авиарежиме, ставьте приложение одним из двух способов ниже.

### iPhone: приложение без интернета, файл IPA

Нужны компьютер (Mac или Windows), кабель и свой Apple ID. Платный аккаунт разработчика не нужен.

1. Скачайте `SAPAR-unsigned.ipa` на <https://saparhack.vercel.app/download> и программу [Sideloadly](https://sideloadly.io) (или AltStore).
2. Подключите iPhone кабелем, перетащите IPA в Sideloadly, введите свой Apple ID, нажмите Start.
3. На iPhone: «Настройки» → «Конфиденциальность и безопасность» → «Режим разработчика» → включить, телефон перезагрузится.
4. «Настройки» → «Основные» → «VPN и управление устройством» → ваш Apple ID → «Доверять».

С бесплатным Apple ID приложение работает 7 дней, потом его ставят заново тем же способом.

### iPhone: приложение без интернета, через Xcode

Нужны Mac с Xcode 15 или новее, Node.js 22 и свой Apple ID.

```bash
git clone https://github.com/crubn/saparhack.git
cd saparhack
npx --yes pnpm@10.33.2 install
npm run ios:sync
npx cap open ios
```

В Xcode: слева проект App → вкладка Signing & Capabilities → Team: ваш Apple ID (Add Account…). Если Xcode пишет, что идентификатор занят, поменяйте Bundle Identifier, например на `kz.sapar.app.ivan`. Сверху выберите подключённый iPhone и нажмите ▶. Дальше пункты 3 и 4 из способа с IPA.

**Офлайн-ИИ на iPhone.** Модель (дообученная Gemma 3 270M Нурлыжана) работает внутри приложения на WebGPU, нужна iOS 26 или новее. В git её нет, перед `npm run ios:sync` её собирают из адаптера `ml/models/gemma270-sapar-lora` (Python 3.11+ с пакетами из `ml/requirements.txt`, `optimum-onnx`, `onnx-ir`):

```bash
python ml/export_web.py
```

Получится папка `ml/web-model` (около 300 МБ), `ios:sync` положит её в приложение. Без неё приложение собирается без модели и честно пишет об этом на экране «Офлайн и ИИ».

### Компьютер

Откройте сайт. Вид телефона: <https://saparhack.vercel.app/phone>.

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
| `CORS_ALLOWED_ORIGINS` | кому ещё можно вызывать API | приложения на Android и iPhone разрешены всегда |
| `NEXT_PUBLIC_APK_URL` | адрес APK для страницы `/download` | страница говорит, что файла ещё нет |
| `NEXT_PUBLIC_IPA_URL` | адрес IPA для страницы `/download` | кнопки IPA нет |
| `NEXT_PUBLIC_API_URL` | сервер для APK и iOS-приложения (отзывы) | приложение копит отзывы на телефоне |

### Общие отзывы и облачный ИИ (по желанию)

1. Создайте проект Supabase и примените `supabase/migrations/*.sql` (SQL Editor или `supabase db push`).
2. Впишите значения в `.env.local`: адрес проекта, ключ `service_role` (только сервер) и для ИИ `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`. Новые ключи `sb_secret_…` не проверены.
3. Проверьте: `npm run backend:check`. Команда вставит и удалит одну демо-запись, ключи не печатает.
4. На хостинге впишите те же переменные в его настройках, не в git.

## Сборка: сайт, Android, iPhone

Код один. Сайт собирает `npm run build` с сервером API. Приложения для Android и iPhone упаковывают статичную копию сайта (`npm run build:static` → `out/`), поэтому открываются без сети. Отзывы они отправляют на сайт <https://saparhack.vercel.app>. Другой адрес задаётся переменной `SAPAR_SITE_URL` в настройках репозитория (Settings → Secrets and variables → Actions → Variables).

| Что | Где взять готовое | Собрать самим |
|---|---|---|
| APK | Actions → APK → артефакт `sapar-debug-apk`, собирается на каждый пуш в `main` | Android SDK и Java 21: `npm run apk:sync`, затем `cd android && ./gradlew assembleDebug` |
| IPA без подписи | Actions → iOS → Run workflow → артефакт `sapar-unsigned-ipa` | Mac с Xcode: `npm run ios:sync`, затем команда ниже |
| Оба файла сразу | `git tag v1.0.0 && git push origin v1.0.0` → Releases | — |

IPA на Mac без подписи:

```bash
npm run ios:sync
cd ios/App
xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath build \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
mkdir -p Payload && cp -R build/Build/Products/Release-iphoneos/App.app Payload/
zip -qry SAPAR-unsigned.ipa Payload
```

Сборка iOS в Actions не запускается на каждый пуш: в приватном репозитории минута на macOS стоит как десять на Linux.

### Выложить сайт (Vercel)

1. Скачайте APK и IPA из Actions и положите в `public/files/` как `SAPAR.apk` и `SAPAR-unsigned.ipa`. Папка в `.gitignore`, в приложения она не попадает.
2. В настройках проекта на Vercel: `NEXT_PUBLIC_DEMO_MODE=true`, `NEXT_PUBLIC_APK_URL=/files/SAPAR.apk`, `NEXT_PUBLIC_IPA_URL=/files/SAPAR-unsigned.ipa`.
3. Соберите и выложите:

```bash
npx vercel link
npx vercel pull --yes --environment=production
npx vercel build --prod
npx vercel deploy --prebuilt --prod
```

Если Vercel отвечает «The commit author doesn't have access to this team», выкладывайте без данных git: `GIT_DIR=/nonexistent npx vercel deploy --prebuilt --prod`.

Без Supabase отзывы на Vercel живут в памяти одного экземпляра сервера и могут пропасть между запросами. Для демо этого хватает. Чтобы отзывы были общими, нужен Supabase (см. выше).

## Стек

Next.js 16, React 19, TypeScript, Tailwind 4, Zod, Vitest, Capacitor 8 (Android, iOS), Supabase (по желанию). Данные: OpenStreetMap и OSRM.

```text
src/domain/      ядро: маршрут, бюджет, пересчёт; чистый TypeScript без сети
src/app/         страницы и API
src/components/  интерфейс
src/server/      отзывы, облачный ИИ, лимиты
public/packs/    данные региона
android/         обёртка APK
ios/             обёртка для iPhone
brain/           решения, план и задачи команды
```

## Проверки

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run pack:validate
npm run lab            # замеры движка: 0 нарушений, разрыв с оптимумом
```

## Что настоящее, а что демо

- **Настоящее:** координаты и дороги (OSM, OSRM), расчёт маршрутов и бюджета, пересчёт. Время в пути — оценка OSRM без пробок и погоды.
- **Допущения:** цены входа, время визитов, топливо, еда и ночлег. В данных они помечены `demo`. Источники: [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).
- **Не обещаем:** что дорога открыта или безопасна. Отзывы людей не подтверждены официально.

## Состояние

Готовность по задачам: [docs/STATUS.md](docs/STATUS.md). Спецификация: [AGENTS.md](AGENTS.md). План и решения: [brain/README.md](brain/README.md).

Map data © OpenStreetMap contributors, ODbL. Routing by OSRM (BSD-2).
