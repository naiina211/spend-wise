import { ArrowLeftRight, Bell, ChartColumn, LayoutDashboard, Repeat, Settings, Target, Wallet } from "lucide-react";

export const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { to: "/budgets", label: "Budgets", icon: Wallet },
  { to: "/analytics", label: "Analytics", icon: ChartColumn },
  { to: "/goals", label: "Savings goals", icon: Target },
  { to: "/recurring", label: "Recurring payments", icon: Repeat },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
];

export const titleFor = (pathname) =>
  NAV.find((n) => (n.end ? pathname === n.to : pathname === n.to || pathname.startsWith(`${n.to}/`)))?.label ?? "SpendWise";
