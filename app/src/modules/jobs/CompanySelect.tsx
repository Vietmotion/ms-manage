import { UiText } from "../../core/components/UiText";
import { NameSuggestions } from "./NameSuggestions";
import { useEffect, useState } from "react";
import { companyTag, subscribeCompanies, type CompanyCatalog, type CompanyRecord } from "../../core/services/repositories/company-catalog.repository";

export function useCompanies(catalog: CompanyCatalog) {
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  useEffect(() => subscribeCompanies(catalog, setCompanies, () => setCompanies([])), [catalog]);
  return companies;
}

export function findCompany(companies: CompanyRecord[], name: string) {
  return companies.find((company) => company.id === companyTag(name));
}

export function CompanySelect({ name, companies, current = "", required = false }: {
  name: string;
  companies: CompanyRecord[];
  current?: string;
  required?: boolean;
}) {
  const matched = findCompany(companies, current);
  const options = [...companies].sort((a, b) => a.company.localeCompare(b.company, "vi"));
  return <select name={name} defaultValue={matched?.company ?? current} required={required}>
    <option value="">Chọn công ty</option>
    {current && current !== matched?.company && <option value={current}>{current}</option>}
    {options.map((company) => <option key={company.id} value={company.company}>{company.company}</option>)}
  </select>;
}
export function clientNames(companies: CompanyRecord[], existingNames: string[]) {
  return new Map([
    ...existingNames.filter((name) => name.trim()).map((name) => [companyTag(name), name.trim()] as const),
    ...companies.map((record) => [record.id, record.company] as const),
  ]);
}

export function ClientNameField({ names, current = "", busy }: {
  names: Map<string, string>;
  current?: string;
  busy: boolean;
}) {
  return <NameSuggestions name="customer" label={<UiText id="Client" />}
    initial={names.get(companyTag(current)) ?? current} busy={busy} useName
    candidates={Array.from(names, ([id, name]) => ({ id, name }))} />;
}
