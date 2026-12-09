export const employeeJobTitles = [
  "CEO",
  "Admin",
  "Account Executive",
  "Illustrator / Designer",
  "Motion / Editor"
] as const;

export type EmployeeJobTitle = typeof employeeJobTitles[number];

export function matchEmployeeJobTitle(raw: string): EmployeeJobTitle | "" {
  const value = raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
  if (/^(ceo|chief executive officer|tong giam doc)$/.test(value)) return "CEO";
  if (/^(admin|administrative|hanh chinh)\b/.test(value)) return "Admin";
  if (value === "chuyen vien kinh doanh" || /^(?:(?:junior|senior) )?account(?: executive)?$/.test(value)) return "Account Executive";
  if (value === "chuyen dong trinh chinh sua" || /\b(?:motion|editor)\b/.test(value)) return "Motion / Editor";
  if (/\b(?:design|designer|illustrator)\b/.test(value)) return "Illustrator / Designer";
  return "";
}
