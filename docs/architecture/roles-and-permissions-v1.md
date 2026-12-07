# Roles and Permissions v1

## Roles
- admin
- manager
- hr
- staff

## Permission Matrix

### Projects
- admin: create, read, update, archive, assign members
- manager: create, read, update own/team projects
- hr: read only
- staff: read assigned/member projects

### Tasks and To-do
- admin: full CRUD for all tasks
- manager: full CRUD for own/team tasks
- hr: read tasks, update assigned tasks
- staff: create personal tasks, update assigned tasks, read visible tasks

### Employees
- admin: full CRUD
- hr: full CRUD
- manager: read team members only
- staff: read own profile only

### Leave Requests
- admin: approve or reject any request
- hr: approve or reject any request
- manager: approve or reject direct report requests
- staff: create and read own requests only

### Announcements
- admin: publish and edit
- manager: publish and edit
- hr: publish and edit
- staff: read only

## Security Rule Direction
- Every write must enforce role checks from users/{uid}.role.
- Staff reads should be restricted to ownership or membership logic.
- HR data should not be readable by standard staff except own profile and own leave records.

## Open Technical Notes
- Keep permission checks mirrored in UI and Firestore rules.
- Add custom claims later only if Firestore lookups become expensive.
