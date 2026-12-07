# Firestore Schema v1

## Principles
- Single company scope in phase 1.
- Role-based access per user document.
- Server timestamps for all createdAt and updatedAt fields.

## Collections

### users/{uid}
Stores identity and role information.

Fields:
- uid: string
- email: string
- displayName: string
- photoURL: string | null
- role: "admin" | "manager" | "hr" | "staff"
- team: string | null
- isActive: boolean
- createdAt: timestamp
- updatedAt: timestamp

### projects/{projectId}
Project metadata.

Fields:
- name: string
- code: string
- description: string
- ownerUid: string
- memberUids: string[]
- status: "active" | "on_hold" | "completed" | "archived"
- startDate: timestamp | null
- dueDate: timestamp | null
- createdBy: string
- createdAt: timestamp
- updatedAt: timestamp

### tasks/{taskId}
Project and personal to-do tasks.

Fields:
- title: string
- description: string
- projectId: string | null
- assigneeUid: string | null
- reporterUid: string
- priority: "low" | "medium" | "high" | "critical"
- status: "todo" | "in_progress" | "review" | "done" | "blocked"
- dueStartDate: timestamp | null
- dueEndDate: timestamp | null
- dueDate: timestamp | null
- tags: string[]
- createdAt: timestamp
- updatedAt: timestamp

### employees/{employeeId}
HR employee profile records.

Fields:
- userUid: string | null
- employeeCode: string
- fullName: string
- email: string
- phone: string | null
- jobTitle: string
- department: string
- startDate: timestamp | null
- managerUid: string | null
- status: "active" | "inactive"
- avatarPath: string | null
- createdAt: timestamp
- updatedAt: timestamp

### leaveRequests/{requestId}
Leave workflow records.

Fields:
- employeeId: string
- userUid: string
- leaveType: "annual" | "sick" | "unpaid"
- startDate: timestamp
- endDate: timestamp
- reason: string
- status: "pending" | "approved" | "rejected"
- approverUid: string | null
- approvedAt: timestamp | null
- rejectionReason: string | null
- attachmentPath: string | null
- createdAt: timestamp
- updatedAt: timestamp

### announcements/{announcementId}
Internal broadcast posts.

Fields:
- title: string
- body: string
- audienceRoles: string[]
- publishedBy: string
- publishedAt: timestamp
- expiresAt: timestamp | null
- createdAt: timestamp
- updatedAt: timestamp

### notifications/{notificationId}
In-app notification records.

Fields:
- recipientUid: string
- type: "task" | "leave" | "announcement"
- title: string
- message: string
- entityType: string
- entityId: string
- isRead: boolean
- createdAt: timestamp

## Suggested Composite Indexes (Initial)
- tasks: assigneeUid + status + dueDate desc
- tasks: projectId + status + updatedAt desc
- leaveRequests: userUid + status + createdAt desc
- leaveRequests: status + createdAt desc
- announcements: publishedAt desc + expiresAt
