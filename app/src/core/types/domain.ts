export type ProjectStatus = "active" | "on_hold" | "completed" | "archived";

export interface ProjectRecord {
  id: string;
  name: string;
  code: string;
  description: string;
  ownerUid: string;
  memberUids: string[];
  status: ProjectStatus;
  startDate: string | null;
  dueDate: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskPriority = "low" | "medium" | "high" | "critical";
export const taskStatuses = ["backlog", "todo", "in_progress", "waiting_on_client", "review", "done", "canceled"] as const;
export type TaskStatus = typeof taskStatuses[number];

export interface TaskRecord {
  proposedJobName?: string;
  personal?: boolean;
  boardId?: string;
  id: string;
  title: string;
  description: string;
  projectId: string | null;
  jobId?: string | null;
  assigneeUid: string | null;
  assigneeUids: string[];
  reporterUid: string;
  priority: TaskPriority;
  status: TaskStatus;
  score?: number | null;
  scoreApproved?: boolean;
  dueStartDate: string | null;
  dueEndDate: string | null;
  dueStartTime: string | null;
  dueEndTime: string | null;
  dueDate: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface TaskCommentRecord {
  id: string;
  taskId: string;
  authorUid: string;
  body: string;
  createdAt: string;
}

export type EmploymentStatus = "probation" | "official" | "resigned";

export interface EmployeeRecord {
  companyEmail?: string;
  id: string;
  userUid: string | null;
  employeeCode: string;
  employeeCodeAliases?: string[];
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  department: string;
  startDate: string | null;
  probationStartDate?: string | null;
  managerUid: string | null;
  status: EmploymentStatus | "active" | "inactive";
  avatarPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export type LeaveType = "annual" | "sick" | "unpaid";
export type LeaveStatus = "pending" | "approved" | "rejected";

export interface LeaveRequestRecord {
  id: string;
  employeeId: string;
  userUid: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  status: LeaveStatus;
  approverUid: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  attachmentPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string;
  audienceRoles: string[];
  publishedBy: string;
  publishedAt: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  type: "task" | "mention" | "leave" | "announcement";
  title: string;
  message: string;
  entityType: string;
  entityId: string;
  isRead: boolean;
  createdAt: string;
}






