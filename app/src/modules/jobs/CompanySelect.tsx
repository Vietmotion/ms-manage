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
    (name.trim() ? companies.find((company) => companyTag(companyDisplayName(company)) === key || company.id === key || company.nameKeys?.includes(key)) : undefined);
}

export function clientNames(companies: CompanyRecord[], existingNames: string[]) {
  return new Map([
    ...existingNames.filter((name) => name.trim()).map((name) => [companyTag(name), name.trim()] as const),
    ...companies.flatMap((record) => [record.id, companyTag(record.company), ...(record.nameKeys ?? [])]
      .map((key) => [key, record.company] as const)),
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
