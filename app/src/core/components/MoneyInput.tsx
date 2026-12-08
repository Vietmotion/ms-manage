import type { FormEvent } from "react";

const groupedAmount = /^(?:\d+|\d{1,3}([., ])\d{3}(?:\1\d{3})*)$/;
const format = new Intl.NumberFormat("vi-VN");

export function parseWholeVnd(raw: string): number | null {
  const value = raw.trim();
  if (!value) return null;
  const amount = Number(value.replace(/[., ]/g, ""));
  if (!groupedAmount.test(value) || !Number.isSafeInteger(amount)) {
    throw new Error("Nhập số tiền VND nguyên, ví dụ 1.000.000.");
  }
  return amount;
}

function groupInput(event: FormEvent<HTMLInputElement>) {
  const input = event.currentTarget;
  const value = input.value;
  const native = event.nativeEvent as InputEvent;
  if (!/^[\d,. ]+$/.test(value) || !/\d/.test(value)) return;
  if (!/^\d+$/.test(native.data ?? "") && !native.inputType?.startsWith("delete") && !groupedAmount.test(value)) return;

  const cursor = input.selectionStart ?? value.length;
  const digitsBeforeCursor = value.slice(0, cursor).replace(/\D/g, "").length;
  const formatted = value.replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (formatted === value) return;

  input.value = formatted;
  let position = 0;
  let digits = 0;
  while (position < formatted.length && digits < digitsBeforeCursor) {
    if (formatted[position] !== ".") digits += 1;
    position += 1;
  }
  input.setSelectionRange(position, position);
}

export function MoneyInput({ name, amount, required }: { name: string; amount?: number | null; required?: boolean }) {
  return <input type="text" name={name} inputMode="numeric" required={required}
    defaultValue={amount == null ? "" : format.format(amount)} onInput={groupInput} />;
}
