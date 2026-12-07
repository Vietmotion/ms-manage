export function normalizeEmployeeCode(value: string): string {
  return value.trim().toUpperCase();
}

const shortEmployeeCode = /^(\d{2,})-[A-Z]+$/;

function employeeCodeNumber(code: string): number {
  const number = shortEmployeeCode.exec(normalizeEmployeeCode(code))?.[1];
  return number ? Number(number) : 0;
}

export function isShortEmployeeCode(code: string): boolean {
  const number = employeeCodeNumber(code);
  return Number.isSafeInteger(number) && number > 0;
}

export function nextEmployeeCodeNumber(codes: string[]): number {
  return codes.reduce((max, code) => {
    const number = employeeCodeNumber(code);
    return Number.isSafeInteger(number) ? Math.max(max, number) : max;
  }, 0) + 1;
}

function asciiWords(value: string): string[] {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/Đ/g, "D").match(/[A-Z]+/g) ?? [];
}

export function nameCodeInitials(name: string): string {
  return asciiWords(name.replace(/\([^)]*\)/g, "")).map((word) => word[0]).join("");
}

export function buildEmployeeCode(number: number, name: string): string {
  const initials = nameCodeInitials(name);
  return `${String(number).padStart(2, "0")}-${initials || "NV"}`;
}

export function isChiefExecutive(jobTitle: string): boolean {
  return /^(CEO|CHIEF EXECUTIVE OFFICER|TONG GIAM DOC)$/.test(asciiWords(jobTitle).join(" "));
}

