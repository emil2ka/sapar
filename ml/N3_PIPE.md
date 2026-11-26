# N3: труба необученной Gemma 3 270M до телефона

Цель: `gemma-3-270m-it` без дообучения → `.litertlm` → Kotlin → ответ на телефоне. Качество ответа тут не важно, важно, что труба работает и сколько она стоит по времени и памяти.
Основание: [`GEMMA_FINETUNE.md`](../brain/tasks/GEMMA_FINETUNE.md), разделы 0 и 5; [официальный туториал](https://developers.google.com/edge/litert-lm/tutorials/convert-and-run).

## Что готово (26.11)

| Часть | Файлы | Проверено |
|---|---|---|
| Обёртка движка (чистый Kotlin) | `android/app/src/main/java/kz/sapar/app/offlineai/OfflineAiEngine.kt` | собирается против `litertlm-android:0.20.0` |
| Capacitor-плагин `OfflineAi` | `android/app/src/main/java/kz/sapar/app/OfflineAiPlugin.kt`, регистрация в `MainActivity.java`, Kotlin 2.4.0 в Gradle | `assembleDebug` проходит (debug APK 59 МБ) |
| Адаптер порта `OfflineAi` (порт Эмиля, `components/offline-ai/port.ts`) | `src/components/offline-ai/native-offline-ai.ts`, подключён в `offline-ai.ts`; временная заглушка удалена | `tests/unit/offline-ai-native.test.ts`, `pnpm typecheck` и `pnpm lint` чисто |
| Проверочное приложение | `ml/android-probe/` (использует тот же `OfflineAiEngine.kt`) | `assembleDebug` проходит (APK 25,7 МБ) |
| Скрипт запуска на телефоне | `ml/android-probe/run-probe.ps1` | не запускался: телефона нет |

Не готово: модель на телефоне, замеры времени и памяти, загрузка модели из приложения (`download` в плагине отвечает «not implemented», это N6).

## Чего не хватает (нужны руки пользователя)

1. **Файл модели.** Официальная сборка `gemma3-270m-it-q8.litertlm` (304 005 120 байт) лежит в закрытом репозитории
   [litert-community/gemma-3-270m-it](https://huggingface.co/litert-community/gemma-3-270m-it): нужно войти в Hugging Face и принять условия Gemma, потом скачать файл.
   Для N3 своего экспорта не нужно: сборка и есть необученная Gemma 3 270M.
2. **Телефон.** Android arm64, USB-отладка включена, подключён по USB, на экране нажато «разрешить отладку».

Дальше одной командой (PowerShell, из корня репозитория):

```
$env:JAVA_HOME='C:\Users\User\dev\jdk-21.0.13.1+2'
.\ml\android-probe\run-probe.ps1 -Model C:\Users\User\Downloads\gemma3-270m-it-q8.litertlm
```

## Свой экспорт (нужен для N6, дообученная модель)

`litert-torch export_hf --model=<папка> --output_dir=<out> --externalize_embedder` (пакет `litert-torch-nightly`, Python 3.11+).
**На Windows не заработало** (пробовал 26.11, Python 3.12, venv): `pip` выбирает только `litert-torch-nightly 0.9.0.dev20260211`, ему нужен `torch<2.10`,
а свежие `torchao` и `ai-edge-litert-nightly` с ним несовместимы (`ScalingType`, `ai_edge_litert.aot.core.types`). Использовать Colab или Linux:

```python
!pip -q install uv
import os; os.environ["PATH"] += ":/root/.local/bin"
!uv tool install litert-torch-nightly          # версию записать в отчёт
!litert-torch export_hf --model=unsloth/gemma-3-270m-it --output_dir=/content/gemma270 --externalize_embedder
!ls -la /content/gemma270 && sha256sum /content/gemma270/model.litertlm
```

`unsloth/gemma-3-270m-it` открыт без входа; условия Gemma Terms of Use те же.

## Что записать в отчёт (`docs/STATUS.md`, строка N3)

- версии `litertlm-android` (0.20.0) и, для своего экспорта, `litert-torch-nightly`;
- размер и SHA-256 `.litertlm`;
- модель телефона, RAM, Android;
- время загрузки модели (`load`), время ответа на 5 отзывов, свободная память и PSS приложения до и после;
- осмысленный ли ответ на `REPORT: ...` (необученная модель формат, скорее всего, не соблюдает: это нормально).

## Известные неизвестные

- Накладывает ли библиотека шаблон чата Gemma сама: в документации прямо не сказано. Проверка на телефоне; если нет, добавить `<start_of_turn>user` вручную.
- Жадная генерация (`temperature = 0`) в документации Kotlin API не описана; проверить `SamplerConfig(topK = 1)`.
- Лимит токенов ответа (64): в API найден `maxOutputToken` у `ConversationConfig`, проверить на деле.
- Читает ли приложение файл из `/data/local/tmp/llm/`: зависит от SELinux телефона; запасной путь `getExternalFilesDir/gemma270.litertlm`, `OfflineAiPlugin` смотрит ещё и в `filesDir/models/`.
