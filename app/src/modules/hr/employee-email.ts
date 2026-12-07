const emailPattern = /^[^\s@|;,]+@[^\s@|;,.]+(?:\.[^\s@|;,.]+)+$/;

export function splitEmployeeEmails(value: string): string[] {
  return value.split(/[|;,\r\n]/).map((entry) => entry.trim()).filter(Boolean);
}

export function normalizeEmployeeEmails(value: string): string {
  const addresses = splitEmployeeEmails(value);
  if (addresses.some((entry) => !emailPattern.test(entry))) {
    throw new Error("Kiểm tra lại từng địa chỉ email. Nếu có nhiều địa chỉ, hãy ngăn cách bằng dấu | hoặc dấu phẩy.");
  }
  return addresses.join(" | ");
}

export function shareEmployeeEmail(first: string, second: string): boolean {
  const addresses = new Set(splitEmployeeEmails(first).filter((entry) => emailPattern.test(entry)).map((entry) => entry.toLowerCase()));
  return splitEmployeeEmails(second).some((entry) => addresses.has(entry.toLowerCase()));
}
