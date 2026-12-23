import { collection, doc, onSnapshot, runTransaction, serverTimestamp, type FirestoreError } from "firebase/firestore";
import { db } from "../../../firebase/config";

export type CompanyCatalog = "clients" | "partners";
export const companyCollections = { clients: "clientCatalog", partners: "partnerCatalog" } as const;

export interface CompanyFields {
  company: string;
  contact: string;
  phone: string;
  email: string;
  highlight: string;
  referral: string;
  bankName?: string;
  bankAccount?: string;
  bankBranch?: string;
  identityNumber?: string;
}
export interface CompanyRecord extends CompanyFields {
  id: string;
  nameKeys?: string[];
}

export function companyTag(company: string) {
  return "company-" + encodeURIComponent(company.trim().replace(/\s+/g, " ").normalize("NFC").toLocaleLowerCase("vi"));
}

export function companyDisplayName(record: CompanyRecord) {
  return record.company || record.contact;
}

export function subscribeCompanies(catalog: CompanyCatalog, onData: (rows: CompanyRecord[]) => void, onError: (error: FirestoreError) => void) {
  let records: CompanyRecord[] | undefined;
  let names = new Map<string, string[]>();
  const emit = () => {
    if (records) onData(records.map((record) => ({ ...record, nameKeys: names.get(record.id) ?? [] })));
  };
  const stopRecords = onSnapshot(collection(db, companyCollections[catalog]), (snapshot) => {
    records = snapshot.docs.map((record) => ({ ...record.data(), id: record.id }) as CompanyRecord);
    emit();
  }, onError);
  const stopNames = catalog === "clients" ? onSnapshot(collection(db, "companyNameClaims", "clientCatalog", "names"), (snapshot) => {
    names = new Map();
    for (const claim of snapshot.docs) {
      const { companyId } = claim.data();
      if (typeof companyId === "string") names.set(companyId, [...(names.get(companyId) ?? []), claim.id]);
    }
    emit();
  }, (error) => { if (error.code !== "permission-denied") onError(error); }) : undefined;
  return () => { stopRecords(); stopNames?.(); };
}

export async function confirmClientAlias(name: string, clientId: string) {
  const key = companyTag(name);
  const ref = doc(db, "companyNameClaims", "clientCatalog", "names", key);
  await runTransaction(db, async (transaction) => {
    const [claim, client, named] = await Promise.all([
      transaction.get(ref), transaction.get(doc(db, "clientCatalog", clientId)),
      transaction.get(doc(db, "clientCatalog", key))
    ]);
    if (!client.exists() || (named.exists() && named.id !== clientId) ||
        (claim.exists() && claim.data().companyId !== clientId)) {
      throw new Error("Tên này đã thuộc hồ sơ khác hoặc khách hàng chuẩn không còn tồn tại.");
    }
    if (!claim.exists() && key !== clientId) transaction.set(ref, { companyId: clientId });
  });
}

export async function saveCompany(catalog: CompanyCatalog, fields: CompanyFields, current?: CompanyRecord, sourceName?: string) {
  const company = fields.company.trim().replace(/\s+/g, " ").normalize("NFC");
  const contact = fields.contact.trim();
  if (!(company || (catalog === "partners" && contact && contact.length <= 120)) ||
      company.length > 120 || Object.values(fields).some((value) => value.length > 500)) {
    throw new Error("Kiểm tra tên công ty hoặc tên người liên hệ và độ dài thông tin.");
  }
  const collectionName = companyCollections[catalog];
  const nameId = company ? companyTag(company) : null;
  const id = current?.id ?? nameId ?? doc(collection(db, collectionName)).id;
  const ref = doc(db, collectionName, id);
  const nameKeyChanged = nameId !== null && (!current || companyTag(current.company) !== nameId);
  const claimRef = nameId ? doc(db, "companyNameClaims", collectionName, "names", nameId) : null;
  const sourceKey = sourceName ? companyTag(sourceName) : null;
  const aliasRef = sourceKey && sourceKey !== nameId ? doc(db, "companyNameClaims", collectionName, "names", sourceKey) : null;
  await runTransaction(db, async (transaction) => {
    const [existing, namedRecord, claim, alias, namedAlias] = await Promise.all([
      transaction.get(ref),
      nameKeyChanged && nameId && id !== nameId ? transaction.get(doc(db, collectionName, nameId)) : null,
      nameKeyChanged && claimRef ? transaction.get(claimRef) : null,
      aliasRef ? transaction.get(aliasRef) : null,
      sourceKey && aliasRef ? transaction.get(doc(db, collectionName, sourceKey)) : null
    ]);
    if (namedRecord?.exists() || (claim?.exists() && claim.data().companyId !== id)) {
      throw new Error("Công ty đã có trong danh mục.");
    }
    if ((alias?.exists() && alias.data().companyId !== id) || (namedAlias?.exists() && namedAlias.id !== id)) {
      throw new Error("Công ty đã có trong danh mục. Hãy chọn khách hàng chuẩn có sẵn.");
    }
    if (existing.exists() !== Boolean(current) ||
        (current && Object.keys(fields).some((key) => (existing.data()?.[key] ?? "") !== (current[key as keyof CompanyFields] ?? "")))) {
      throw new Error("Công ty đã có trong danh mục hoặc hồ sơ đã thay đổi. Hãy mở lại danh mục.");
    }
    if (id !== nameId && claimRef && claim && !claim.exists()) transaction.set(claimRef, { companyId: id });
    if (aliasRef && !alias?.exists()) transaction.set(aliasRef, { companyId: id });
    transaction.set(ref, { ...fields, company, contact, updatedAt: serverTimestamp() });
  });
}
