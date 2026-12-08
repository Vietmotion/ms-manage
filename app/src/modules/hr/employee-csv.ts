import { matchEmployeeJobTitle } from "./employee-job-title";
import { employmentDate } from "../../core/utils/employee-pay";
import { normalizeEmployeeEmails } from "./employee-email";
import type { EmployeeFields, OfficialEmployeeProfile } from "../../core/services/repositories/employee-profiles.repository";

const aliases: Record<Exclude<keyof EmployeeFields, "employeeCodeAliases" | "companyEmail"> | "salary", string[]> = {
  employeeCode: ["employeecode", "employeeid", "code", "manhanvien", "manv"],
  fullName: ["fullname", "name", "hoten", "hovaten", "tennhanvien"],
  email: ["email", "workemail"],
  phone: ["phone", "phonenumber", "sodienthoai", "dienthoai", "sdt", "sodt"],
  jobTitle: ["jobtitle", "position", "chucdanh", "chucvu", "vitri"],
  startDate: ["startdate", "hiredate", "ngayvaolam", "ngaybatdau"],
  probationStartDate: ["probationstartdate", "probationdate", "ngaythuviec", "ngaybatdauthuviec"],
  status: ["status", "trangthai"],
  salary: ["salary", "monthlysalary", "luong", "luongthang", "luongcoban", "luongvnd", "luongnet", "luongnetchinhthuc"]
};

function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
}

function readRows(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    if (quoted) {
      if (char !== '"') value += char;
      else if (csv[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n" || char === "\r") {
      row.push(value);
      value = "";
      closed = false;
      if (char !== ",") {
        if (row.some((cell) => cell.trim())) rows.push(row);
        row = [];
        if (char === "\r" && csv[index + 1] === "\n") index += 1;
      }
    } else if (closed) {
      if (char !== " " && char !== "\t") throw new Error("Unexpected text after a quoted CSV field.");
    } else if (char === '"') {
      if (value.length) throw new Error("Unexpected quote in a CSV field.");
      quoted = true;
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("An opening CSV quote has no closing quote.");
  row.push(value);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function employeeDate(value: string): string {
  if (!value) return "";
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const date = local ? [local[3], local[2].padStart(2, "0"), local[1].padStart(2, "0")].join("-") : value;
  const parsed = new Date(date + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(+parsed) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("Use YYYY-MM-DD or DD/MM/YYYY for start dates.");
  }
  return date;
}

export function monthlySalary(value: string): number | null {
  if (!value) return null;
  value = value.replace(/\s*(?:VND|[đ₫])$/i, "").trim();
  const integer = /^\d+$/.test(value) ? value : /^(?:\d{1,3})([., ])\d{3}(?:\1\d{3})*$/.test(value)
    ? value.replace(/[., ]/g, "") : "";
  const amount = Number(integer);
  if (!integer || !Number.isSafeInteger(amount)) throw new Error("Monthly salary must be a whole, non-negative VND amount.");
  return amount;
}

export interface CsvEmployee {
  fields: Partial<EmployeeFields> & Pick<EmployeeFields, "employeeCode" | "fullName">;
  salary?: number;
  officialProfile?: OfficialEmployeeProfile;
}

export function parseEmployeeCsv(csv: string, filename = "") {
  const sourceRows = readRows(csv.replace(/^\uFEFF/, ""));
  const officialHeader = sourceRows.findIndex((row) => {
    const names = row.map(normalize);
    return ["hoten", "vitri", "cccd", "mabhxh", "ngaykyhdld", "luong"].every((key) => names.includes(key));
  });
  if (officialHeader >= 0) return parseOfficialEmployees(sourceRows.slice(officialHeader), filename, officialHeader);
  return parseStandardEmployees(sourceRows);
}

function parseStandardEmployees(sourceRows: string[][]) {
  const [header = [], ...rows] = sourceRows;
  const keys = header.map((name) => (Object.keys(aliases) as (keyof typeof aliases)[])
    .find((key) => aliases[key].includes(normalize(name))));
  const recognized = keys.filter(Boolean);
  if (new Set(recognized).size !== recognized.length) throw new Error("Two CSV columns map to the same employee field.");
  if (!keys.includes("employeeCode") || !keys.includes("fullName")) {
    throw new Error("CSV requires Employee Code and Full Name columns (or Mã nhân viên and Họ tên).");
  }
  if (!rows.length) throw new Error("The CSV contains no employees.");
  if (rows.length > 200) throw new Error("Import up to 200 employees at a time.");

  const employees: CsvEmployee[] = [];
  const errors: string[] = [];
  const codes = new Set<string>();
  rows.forEach((row, index) => {
    try {
      if (row.length !== header.length) throw new Error("Column count does not match the header.");
      const values = Object.fromEntries(keys.flatMap((key, column) => key ? [[key, row[column].trim()]] : []));
      const { employeeCode, fullName, email, phone, jobTitle, startDate, probationStartDate, status, salary } = values;
      if (!/^[\w-]{1,80}$/.test(employeeCode ?? "") || !fullName) {
        throw new Error("Enter a name and an employee code using letters, digits, underscores or hyphens.");
      }
      if (codes.has(employeeCode.toUpperCase())) throw new Error("Duplicate employee code.");
      const fields: CsvEmployee["fields"] = { employeeCode, fullName };
      if (email) fields.email = normalizeEmployeeEmails(email);
      if (phone) fields.phone = phone;
      if (jobTitle) fields.jobTitle = matchEmployeeJobTitle(jobTitle) || jobTitle;
      if (startDate) fields.startDate = employeeDate(startDate);
      if (probationStartDate) fields.probationStartDate = employeeDate(probationStartDate);
      if (status) {
        const normalized = normalize(status);
        if (["active", "official", "danglam", "danglamviec", "chinhthuc"].includes(normalized)) fields.status = "official";
        else if (["probation", "thuviec"].includes(normalized)) fields.status = "probation";
        else if (["inactive", "resigned", "nghiviec", "danghi", "danghiviec", "khonghoatdong"].includes(normalized)) fields.status = "resigned";
        else throw new Error("Trạng thái phải là Thử việc, Chính thức hoặc Nghỉ việc.");
      }
      const amount = monthlySalary(salary ?? "");
      employees.push({ fields, ...(amount === null ? {} : { salary: amount }) });
      codes.add(employeeCode.toUpperCase());
    } catch (error) {
      errors.push(`Record ${index + 2}: ${(error as Error).message}`);
    }
  });
  return { employees, errors, warnings: [] as string[], ignored: header.filter((name, index) => name.trim() && !keys[index]) };
}


function parseOfficialEmployees(sourceRows: string[][], filename: string, headerIndex: number) {
  const [header, ...rows] = sourceRows;
  const indexes = header.map(normalize);
  const period = /tháng\s*(\d{1,2})[.\/-](\d{4})/i.exec(filename.normalize("NFC"));
  const sourcePeriod = period && Number(period[1]) >= 1 && Number(period[1]) <= 12
    ? period[2] + "-" + period[1].padStart(2, "0") : undefined;
  const employees: CsvEmployee[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const codes = new Set<string>();
  const officialKeys = ["hoten", "vitri", "ngaysinh", "cccd", "mabhxh", "mst", "sodt", "email",
    "ngaythuviec", "ngaykyhdld", "sobhxh", "luong", "luongngay", "luonggio",
    "ngayketthuc", "ghichu", "note", "cachtinhot", "stt"];
  const salaryIndex = indexes.indexOf("luong");
  if (rows.length > 200) throw new Error("Import up to 200 employees at a time.");
  rows.forEach((row, index) => {
    const record = index + headerIndex + 2;
    const value = (key: string) => row[indexes.indexOf(key)]?.trim() ?? "";
    try {
      const fullName = value("hoten");
      if (!fullName) {
        warnings.push(`Record ${record} has no employee name and was skipped. Review any pay or notes on that record separately.`);
        return;
      }
      if (row.length !== header.length) throw new Error("Column count does not match the header.");
      const employeeCode = "NV-" + fullName.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()
        .replace(/Đ/g, "D").replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 72);
      if (employeeCode === "NV-" || codes.has(employeeCode)) {
        throw new Error("Employee names conflict. Add distinct employee codes before importing.");
      }
      const officialProfile: OfficialEmployeeProfile = {
        sourcePeriod,
        birthDate: employeeDate(value("ngaysinh")) || undefined,
        identityNumber: value("cccd") || undefined,
        socialInsuranceNumber: value("mabhxh") || undefined,
        taxCode: value("mst") || undefined,
        probationDate: employeeDate(value("ngaythuviec")) || undefined,
        contractDate: employeeDate(value("ngaykyhdld")) || undefined,
        insuranceBook: value("sobhxh") || undefined,
        unlabeledPayVnd: !header[salaryIndex + 1]?.trim() ? monthlySalary(row[salaryIndex + 1]?.trim() ?? "") ?? undefined : undefined,
        dailyPayVnd: monthlySalary(value("luongngay")) ?? undefined,
        hourlyPayVnd: monthlySalary(value("luonggio")) ?? undefined,
        endDate: employeeDate(value("ngayketthuc")) || undefined,
        remarks: value("ghichu") || undefined,
        notes: value("note") || undefined,
        overtimeNote: value("cachtinhot") || undefined
      };
      const fields: CsvEmployee["fields"] = { employeeCode, fullName };
      const jobTitle = value("vitri");
      if (jobTitle) fields.jobTitle = matchEmployeeJobTitle(jobTitle) || jobTitle;
      const email = value("email");
      if (email) {
        try {
          fields.email = normalizeEmployeeEmails(email);
        } catch {
          fields.email = email;
          warnings.push(`Record ${record} contains a legacy email value to review.`);
        }
      }
      if (value("sodt")) fields.phone = value("sodt");
      if (officialProfile.probationDate) {
        fields.startDate = officialProfile.probationDate;
        fields.probationStartDate = officialProfile.probationDate;
      }
      if (officialProfile.endDate && officialProfile.endDate <= employmentDate()) {
        fields.status = "resigned";
      } else if (officialProfile.probationDate) {
        fields.status = "probation";
      }
      const salary = monthlySalary(value("luong"));
      employees.push({
        fields,
        ...(salary === null ? {} : { salary }),
        officialProfile: Object.fromEntries(Object.entries(officialProfile).filter(([, value]) => value !== undefined))
      });
      codes.add(employeeCode);
    } catch (error) {
      errors.push(`Record ${record}: ${(error as Error).message}`);
    }
  });
  if (!employees.length && !errors.length) errors.push("The CSV contains no employee records.");
  return { employees, errors, warnings, ignored: header.filter((name) => name.trim() && !officialKeys.includes(normalize(name)))
    .map((name) => name.length > 80 ? "OT example in the header" : name) };
}







