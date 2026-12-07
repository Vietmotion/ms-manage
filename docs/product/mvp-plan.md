# Mighty Stone MVP Plan (3-4 Weeks)

## Product Scope
Mighty Stone main app phase 1 includes:
- Project Management
- To-do List
- HR records
- Internal announcements

## Target Users and Roles
- Admin/Owner
- Manager
- HR
- Staff/Employee

## Platform and Stack
- Web app for desktop and mobile browsers
- React + TypeScript + Vite
- Firebase Auth (Google Sign-In)
- Cloud Firestore
- Firebase Storage for attachments and avatars
- Locale: English
- Timezone: Asia/Ho_Chi_Minh

## Delivery Phases

### Phase 0 - Foundation (2-3 days)
- Initialize React app in app folder.
- Connect Firebase project and environment variables.
- Build authentication flow and role-based route guard.
- Create base layout, navigation, and permission helper.

Definition of done:
- User can sign in with Google.
- User role loads from Firestore users collection.
- Unauthorized routes are blocked.

### Phase 1 - Project + To-do (1-1.5 weeks)
- Project list and project details.
- Task CRUD with status, assignee, due date, priority.
- Board/List switch for tasks.
- Personal and project-level to-do views.
- Task statuses: todo, in_progress, review, done, blocked.

Definition of done:
- Manager/Admin can create/edit/delete projects and tasks.
- Staff can update task status and own tasks.
- Basic filtering and sorting work on both desktop and mobile widths.

### Phase 2 - HR Core (1 week)
- Employee profile directory.
- Leave request workflow: submit, approve, reject.
- Payroll placeholder screen (read-only, no payroll calculation).
- Leave types: annual, sick, unpaid.

Definition of done:
- HR and Admin can manage employee data.
- Employees can submit leave requests.
- Managers/HR can process requests.

### Phase 3 - Internal Announcements + Hardening (4-5 days)
- Create and publish announcements.
- Read receipts (optional if time permits).
- Validation, loading states, and error UX improvements.
- Firestore security rules hardening and QA pass.
- In-app notifications for tasks, leave updates, and announcements.
- Email notification channel prepared for later Firebase Functions phase.

Definition of done:
- Announcements visible by role and recency.
- Core workflows pass smoke tests.
- Security rules protect sensitive HR data.

## MVP Backlog (High Priority)
- Global search for projects, tasks, employees.
- Notifications for due tasks and leave request updates.
- Activity log per project.

## Non-Goals for Phase 1
- Native mobile apps.
- Full payroll engine.
- Advanced analytics dashboards.

## Key Risks and Mitigation
- Risk: Role permissions become inconsistent.
  - Mitigation: Centralize role checks in one permission utility.
- Risk: Firestore rules drift from UI logic.
  - Mitigation: Define role matrix first and test rules early.
- Risk: Scope creep during HR module.
  - Mitigation: Keep HR to profiles + leave + payroll placeholder only.

## Immediate Next Build Actions
1. Bootstrap React + TypeScript + Vite under app.
2. Add Firebase SDK and environment setup.
3. Implement auth + role guard first before feature screens.
4. Build Project and To-do modules first.
5. Add Storage upload paths for employee avatars and leave attachments.
