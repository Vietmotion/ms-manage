import { useContext } from "react";
import { UiLanguageContext } from "../../core/components/UiText";
import { useAuth } from "../../core/hooks/useAuth";

const calendarHome = "https://calendar.google.com/calendar/";

export function MyCalendarPage() {
  const { user } = useAuth();
  const calendarId = user?.email.trim();
  const isVietnamese = useContext(UiLanguageContext) === "vi";
  const title = isVietnamese ? "Lịch của tôi" : "My Calendar";
  const params = new URLSearchParams({
    src: calendarId ?? "", ctz: "Asia/Bangkok", hl: isVietnamese ? "vi" : "en",
    mode: "AGENDA", showTitle: "0", showTabs: "0", showPrint: "0", showCalendars: "0"
  });

  return <section className="panel stack-gap personal-dashboard-calendar">
    <header className="ms-work-heading">
      <h3>{title}</h3>
      <a className="ghost-btn" href={calendarHome} target="_blank" rel="noopener noreferrer">
        {isVietnamese ? "Mở Google Calendar" : "Open Google Calendar"}
      </a>
    </header>
    {calendarId
      ? <iframe className="my-calendar-frame" src={`${calendarHome}embed?${params}`}
          title={title} loading="lazy" />
      : <p className="muted">{isVietnamese ? "Không tìm thấy email Google của tài khoản này." : "No Google email is available for this account."}</p>}
  </section>;
}
