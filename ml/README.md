# ml/: офлайн-модель для отзывов (Gemma 3 270M)

Задача и пороги: [`brain/tasks/GEMMA_FINETUNE.md`](../brain/tasks/GEMMA_FINETUNE.md). Здесь только инструменты.
Python 3.11+, для данных нужна одна стандартная библиотека. Для обучения (`train.py`) нужен GPU.

## Обучение и экспорт

```
python ml/train.py --help                                    # LoRA на 4 ГБ: --lora, lr 2e-4, --micro-batch 2
python ml/merge_lora.py --adapter ml/out/lora1/best --out ml/out/lora1/merged
python ml/eval.py --model ml/out/lora1/merged --data ml/data/dev.jsonl
python ml/colab/build_bundle.py --adapter ml/out/lora1/best  # архив для Colab в ml/out/colab/
```

Экспорт в `.litertlm` и оценка сжатой модели: ноутбук [`colab/export_gemma.ipynb`](colab/export_gemma.ipynb) (на Windows экспорт не работает).

Обученная модель: адаптер в [`models/gemma270-sapar-lora`](models/gemma270-sapar-lora/README.md), слитые веса в GitHub Releases `model-gemma270-lora1`.

## Формат

Вход: `REPORT: <текст>`. Ответ: до 5 строк `type|severity|polarity|wait|price` или `none`.
Правила разбора и проверка чисел: [`review_format.py`](review_format.py). TS-двойник, который работает в приложении: `src/components/offline-ai/report-output.ts` и `numbers-in-text.ts`
(26.11: он принимает все метки train и dev и не отбрасывает ни одного числа).

Соглашения разметки, которые проверяет валидатор:
- один тип события не повторяется в ответе;
- `wait` бывает только у `closure | crowd | parking | toilet | other`, `price` только у `price | parking`;
- число в `wait` и `price` обязано быть в тексте отзыва (цифрами или словами, часы переводятся в минуты);
- «очереди не было» не событие, а `none` или другие события;
- `p` значит «происходит сейчас», `r` значит «уже решено».

## Как получить данные

```
python ml/make_labels.py --split train --n 3000 --seed 11   # метки (ответ первым)
python ml/make_labels.py --split dev   --n 300  --seed 22   # другие места и стили
# дешёвая модель пишет тексты по ml/GENERATION_BRIEF.md в ml/data/generated/<split>/*.jsonl
python ml/assemble.py --split train                         # склейка + проверки, брак в ml/data/rejected/
python ml/validate_data.py                                  # итоговая проверка, утечки test в train/dev
```

`ml/data/todo/<split>.jsonl` показывает метки, для которых тексты ещё не написаны или были отбракованы.

Тест (100 отзывов: 50 ru, 35 kk, 15 mix) пишется **руками** в `ml/data/test.jsonl`, формат строки
`{"id","lang","text","target"}`. В обучение он не попадает; `validate_data.py` падает, если текст теста совпал с train или dev.

## Тесты

```
python -m unittest discover -s ml/tests
```
