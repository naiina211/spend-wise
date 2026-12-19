import { lazy } from "react";
import { Route, Routes } from "react-router-dom";
import { Bell, ChartColumn, Repeat, Settings, Target, Wallet } from "lucide-react";
import AppShell from "@/components/layout/AppShell";
import { ToastProvider } from "@/context/ToastContext";
import { ProtectedRoute, PublicOnlyRoute } from "@/routes/guards";

// Each page is its own chunk, so heavy ones (charts, later) never slow down sign-in.
const Login = lazy(() => import("@/pages/Login"));
const Register = lazy(() => import("@/pages/Register"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Transactions = lazy(() => import("@/pages/transactions/Transactions"));
const ComingSoon = lazy(() => import("@/pages/ComingSoon"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const soon = (icon, title, description) => <ComingSoon icon={icon} title={title} description={description} />;

export default function App() {
  return (
    <ToastProvider>
    <Routes>
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="transactions" element={<Transactions />} />
          <Route path="budgets" element={soon(Wallet, "Budgets", "Set monthly limits and watch how much of each you've used.")} />
          <Route path="analytics" element={soon(ChartColumn, "Analytics", "Charts of your income, spending and savings over any period.")} />
          <Route path="goals" element={soon(Target, "Savings goals", "Set a target, add contributions and track your progress.")} />
          <Route path="recurring" element={soon(Repeat, "Recurring payments", "Rent, subscriptions and salary that add themselves on schedule.")} />
          <Route path="notifications" element={soon(Bell, "Notifications", "Budget alerts, goal milestones and monthly summaries.")} />
          <Route path="settings" element={soon(Settings, "Settings", "Your profile, password, currency and categories.")} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
    </ToastProvider>
  );
}
