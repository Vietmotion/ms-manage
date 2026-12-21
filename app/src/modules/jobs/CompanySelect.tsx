import { UiText } from "../../core/components/UiText";
import { NameSuggestions } from "./NameSuggestions";
import { useEffect, useState } from "react";
import { companyDisplayName, companyTag, subscribeCompanies, type CompanyCatalog, type CompanyRecord } from "../../core/services/repositories/company-catalog.repository";

export function useCompanies(catalog: CompanyCatalog) {
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  useEffect(() => subscribeCompanies(catalog, setCompanies, () => setCompanies([])), [catalog]);
  return companies;
}

export function findCompany(companies: CompanyRecord[], name: string, id?: string | null) {
  const key = companyTag(name);
  return (id ? companies.find((company) => company.id === id) : undefined) ??
    (name.trim() ? companies.find((company) => companyTag(companyDisplayName(company)) === key || company.id === key) : undefined);
}

export function CompanySelect({ name, companies, current = "", currentId, required = false }: {
  name: string;
  companies: CompanyRecord[];
  current?: string;
  currentId?: string;
  required?: boolean;
}) {
  const matched = findCompany(companies, current, currentId);
  const options = [...companies].sort((a, b) => companyDisplayName(a).localeCompare(companyDisplayName(b), "vi"));
  return <select name={name} defaultValue={matched?.id ?? (current ? "__legacy__" : "")} required={required}>
    <option value="">Chọn đối tác</option>
    {current && !matched && <option value="__legacy__">{current}</option>}
    {options.map((company) => <option key={company.id} value={company.id}>{companyDisplayName(company)}</option>)}
  </select>;
}
export function clientNames(companies: CompanyRecord[], existingNames: string[]) {
  return new Map([
    ...existingNames.filter((name) => name.trim()).map((name) => [companyTag(name), name.trim()] as const),
    ...companies.flatMap((record) => [[record.id, record.company] as const, [companyTag(record.company), record.company] as const]),
  ]);
}

export function ClientNameField({ names, current = "", busy }: {
  names: Map<string, string>;
  current?: string;
  busy: boolean;
}) {
  return <NameSuggestions name="customer" label={<UiText id="Client" />}
    initial={names.get(companyTag(current)) ?? current} busy={busy} useName
    candidates={Array.from(new Set(names.values()), (name) => ({ id: companyTag(name), name }))} />;
}
