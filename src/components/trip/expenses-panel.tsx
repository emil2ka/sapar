"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/domain/replan";
import type { Expense, Trip } from "@/domain/types";
import { formatKzt } from "@/i18n/format";
import { formatMoment, tripMessages } from "@/i18n/trip";
import { useLocale, useMessages } from "@/i18n/use-locale";
import { categoryLabel } from "./category-label";
import { SelectField, TextField } from "./fields";
import { MAX_EXPENSE_KZT } from "./trip-actions";
import { isExpenseCategory, parseKzt } from "./trip-budget";

export type ExpenseDraft = { category: ExpenseCategory; amountKzt: number; note: string };

type ExpensesPanelProps = {
  trip: Trip;
  onAdd: (draft: ExpenseDraft) => Promise<boolean>;
  onRemove: (expense: Expense) => void;
};

export const EXPENSES_HEADING_ID = "trip-expenses";
const MAX_NOTE = 500;

export function ExpensesPanel({ trip, onAdd, onRemove }: ExpensesPanelProps) {
  const t = useMessages(tripMessages);
  const locale = useLocale();
  const latestFirst = [...trip.expenses].reverse();
  return (
    <Card>
      <h2 id={EXPENSES_HEADING_ID} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t.expensesTitle}
      </h2>
      <ExpenseForm onAdd={onAdd} />
      {latestFirst.length === 0 ? (
        <p className="mt-4 text-mute">{t.expensesNone}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {latestFirst.map((expense) => {
            const label = categoryLabel(expense.category, t);
            return (
              <li key={expense.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="tabular-nums">
                    {label}, {formatKzt(expense.amountKzt)}
                  </p>
                  {expense.note ? <p className="break-words text-sm">{expense.note}</p> : null}
                  <p className="text-sm text-mute">{formatMoment(expense.createdAt, locale)}</p>
                </div>
                <Button
                  variant="quiet"
                  className="shrink-0"
                  aria-label={t.deleteExpense(`${label}, ${formatKzt(expense.amountKzt)}`)}
                  onClick={() => onRemove(expense)}
                >
                  {t.delete}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ExpenseForm({ onAdd }: { onAdd: ExpensesPanelProps["onAdd"] }) {
  const t = useMessages(tripMessages);
  const id = useId();
  const [category, setCategory] = useState<ExpenseCategory>("fuel");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<"amount" | "note" | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const amountKzt = parseKzt(amount);
    if (amountKzt === null || amountKzt < 1 || amountKzt > MAX_EXPENSE_KZT) {
      setError("amount");
      document.getElementById(`${id}-amount`)?.focus();
      return;
    }
    if (note.trim().length > MAX_NOTE) {
      setError("note");
      document.getElementById(`${id}-note`)?.focus();
      return;
    }
    setSaving(true);
    const added = await onAdd({ category, amountKzt, note });
    setSaving(false);
    if (!added) return;
    setAmount("");
    setNote("");
  };

  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          id={`${id}-category`}
          label={t.category}
          value={category}
          onChange={(event) => {
            if (isExpenseCategory(event.target.value)) setCategory(event.target.value);
          }}
        >
          {EXPENSE_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {categoryLabel(value, t)}
            </option>
          ))}
        </SelectField>
        <TextField
          id={`${id}-amount`}
          label={t.amount}
          inputMode="numeric"
          autoComplete="off"
          value={amount}
          error={error === "amount" ? t.amountError : null}
          onChange={(event) => {
            setError(null);
            setAmount(event.target.value);
          }}
        />
      </div>
      <TextField
        id={`${id}-note`}
        label={t.note}
        autoComplete="off"
        value={note}
        error={error === "note" ? t.noteError : null}
        onChange={(event) => {
          setError(null);
          setNote(event.target.value);
        }}
      />
      <Button type="submit" variant="secondary" disabled={saving}>
        {t.addExpense}
      </Button>
    </form>
  );
}
