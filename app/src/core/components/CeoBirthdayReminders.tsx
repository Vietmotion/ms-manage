import { useContext, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { EmployeeRecord } from "../types/domain";
import { subscribeEmployeeCompensation, type EmployeeCompensation } from "../services/repositories/employee-profiles.repository";
import { subscribeEmployees } from "../services/repositories/hr.repository";
import { birthdayReminder } from "../utils/birthday-reminders";
import { employmentDate } from "../utils/employee-pay";
import { UiLanguageContext } from "./UiText";

export function CeoBirthdayReminders({
  uid, embedded = false, sharedEmployees
}: { uid: string; embedded?: boolean; sharedEmployees?: EmployeeRecord[] }) {
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [compensation, setCompensation] = useState<Record<string, EmployeeCompensation>>({});
  const [today, setToday] = useState(employmentDate);
  const vietnamese = useContext(UiLanguageContext) === "vi";
  const hasSharedEmployees = sharedEmployees !== undefined;

  useEffect(() => {
    if (hasSharedEmployees) return;
    return subscribeEmployees(uid, "admin", setEmployees, () => setEmployees([]));
  }, [uid, hasSharedEmployees]);

  useEffect(() => {
    const stopCompensation = subscribeEmployeeCompensation(setCompensation, () => setCompensation({}));
    const timer = window.setInterval(() => setToday(employmentDate()), 60_000);
    return () => {
      stopCompensation();
      window.clearInterval(timer);
    };
  }, [uid]);

  const reminders = (sharedEmployees ?? employees).flatMap((employee) => {
    const profile = compensation[employee.id]?.officialProfile;
    if (["resigned", "inactive"].includes(employee.status) || (profile?.endDate && profile.endDate < today)) return [];
    const reminder = birthdayReminder(profile?.birthDate, today);
    return reminder ? [{ ...reminder, employee }] : [];
  }).sort((a, b) => a.days - b.days || a.employee.fullName.localeCompare(b.employee.fullName, "vi"));

  if (!reminders.length) return null;
  const heading = vietnamese ? "Nhắc sinh nhật" : "Birthday reminders";
  return <aside className={embedded ? "ceo-birthday-reminders" : "panel ceo-birthday-reminders"} aria-label={heading}>
    <Link to="/hr">{heading}</Link>
    <ul aria-live="polite">{reminders.map(({ employee, days, date }) => (
      <li key={employee.id}>
        <strong>{employee.fullName}</strong> · {date.slice(5).split("-").reverse().join("/")} · {
          vietnamese ? (days === 0 ? "Hôm nay" : `Còn ${days} ngày`)
            : (days === 0 ? "Today" : `In ${days} ${days === 1 ? "day" : "days"}`)
        }
      </li>
    ))}</ul>
  </aside>;
}
