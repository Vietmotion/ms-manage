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
}

export function companyTag(company: string) {
  return "company-" + encodeURIComponent(company.trim().replace(/\s+/g, " ").normalize("NFC").toLocaleLowerCase("vi"));
}

export function companyDisplayName(record: CompanyRecord) {
  return record.company || record.contact;
}

export function subscribeCompanies(catalog: CompanyCatalog, onData: (rows: CompanyRecord[]) => void, onError: (error: FirestoreError) => void) {
  return onSnapshot(collection(db, companyCollections[catalog]), (snapshot) => {
    onData(snapshot.docs.map((record) => ({ ...record.data(), id: record.id }) as CompanyRecord));
  }, onError);
}

export async function saveCompany(catalog: CompanyCatalog, fields: CompanyFields, current?: CompanyRecord) {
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
  await runTransaction(db, async (transaction) => {
    const [existing, namedRecord, claim] = await Promise.all([
      transaction.get(ref),
      nameKeyChanged && nameId && id !== nameId ? transaction.get(doc(db, collectionName, nameId)) : null,
      nameKeyChanged && claimRef ? transaction.get(claimRef) : null
    ]);
    if (namedRecord?.exists() || (claim?.exists() && claim.data().companyId !== id)) {
      throw new Error("Công ty đã có trong danh mục.");
    }
    if (existing.exists() !== Boolean(current) ||
        (current && Object.keys(fields).some((key) => (existing.data()?.[key] ?? "") !== (current[key as keyof CompanyFields] ?? "")))) {
      throw new Error("Công ty đã có trong danh mục hoặc hồ sơ đã thay đổi. Hãy mở lại danh mục.");
    }
    if (id !== nameId && claimRef && claim && !claim.exists()) transaction.set(claimRef, { companyId: id });
    transaction.set(ref, { ...fields, company, contact, updatedAt: serverTimestamp() });
  });
}
