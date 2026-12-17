import { Navigate, Route, Routes } from "react-router-dom";
import { AppLayout } from "../core/layouts/AppLayout";
import { ProtectedRoute } from "./ProtectedRoute";
import { SignInPage } from "../modules/auth/SignInPage";
import { TaskBoardsPage } from "../modules/todos/TaskBoardsPage";
import { HRPage } from "../modules/hr/HRPage";
import { HRWorkspace } from "../modules/hr/HRWorkspace";
import { MainboardPage } from "../modules/mainboard/MainboardPage";

import { WorkWorkspace } from "../modules/hr/WorkWorkspace";
import { MyWorkPage } from "../modules/hr/MyWorkPage";
import { OvertimePage } from "../modules/hr/OvertimePage";
import { LeaveReviewPage } from "../modules/hr/LeaveReviewPage";

import { BusinessCatalogPage } from "../modules/jobs/BusinessCatalogPage";
import { JobsPage } from "../modules/jobs/JobsPage";
import { FinancePage, FinanceWorkspace } from "../modules/finance/FinancePage";
import { OutsourcingPage } from "../modules/finance/OutsourcingPage";
import { ExpensesPage } from "../modules/finance/ExpensesPage";
import { FinanceReportPage } from "../modules/finance/FinanceReportPage";
import { LoginManagementPage } from "../modules/hr/LoginManagementPage";
import { useAuth } from "../core/hooks/useAuth";
import { canReadFinance, canReadFullFinance } from "../core/types/auth";

function FinanceIndex() {
  const { user } = useAuth();
  return canReadFullFinance(user) ? <FinanceReportPage /> : <Navigate to="/finance/projects" replace />;
}

function FinanceExpenses() {
  const { user } = useAuth();
  return canReadFinance(user) ? <ExpensesPage /> : <Navigate to="/forbidden" replace />;
}

function ForbiddenPage() {
  return (
    <div className="center-screen">
      <div className="panel">
        <h2>Permission Required</h2>
        <p>Your role does not have access to this section.</p>
      </div>
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage />} />
      <Route path="/forbidden" element={<ForbiddenPage />} />

      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/projects" replace />} />
        <Route path="/projects" element={<MainboardPage />} />
        <Route path="/todos" element={<TaskBoardsPage />} />
        <Route path="/todos/boards/:boardId" element={<TaskBoardsPage />} />
        <Route path="/my-tasks" element={<TaskBoardsPage scope="mine" />} />
        <Route path="/finance" element={<FinanceWorkspace />}>
          <Route index element={<FinanceIndex />} />
          <Route path="projects" element={<FinancePage />} />
          <Route path="outsourcing" element={<OutsourcingPage />} />
          <Route path="expenses" element={<FinanceExpenses />} />
          <Route path="clients" element={<BusinessCatalogPage catalog="clients" />} />
        </Route>
        <Route path="/my-work" element={<WorkWorkspace />}>
          <Route path="calendar" element={<Navigate to="/my-work" replace />} />
          <Route index element={<MyWorkPage />} />
          <Route path="jobs" element={<JobsPage />} />
          <Route path="clients" element={<BusinessCatalogPage catalog="clients" />} />
          <Route path="partners" element={<BusinessCatalogPage catalog="partners" />} />
          <Route path="access" element={<LoginManagementPage />} />
        </Route>
        <Route path="/jobs" element={<Navigate to="/my-work/jobs" replace />} />
        <Route
          path="/hr"
          element={
            <HRWorkspace />
          }
        >
          <Route index element={<HRPage />} />
          <Route path="leave" element={<LeaveReviewPage />} />
          <Route path="overtime" element={<OvertimePage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/projects" replace />} />
    </Routes>
  );
}




