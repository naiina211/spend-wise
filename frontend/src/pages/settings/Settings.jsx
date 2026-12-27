import { Link, useSearchParams } from "react-router-dom";
import { Lock, Tags, User } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { CategoriesSection } from "./CategoriesSection";
import { ProfileSection } from "./ProfileSection";
import { SecuritySection } from "./SecuritySection";

const SECTIONS = [
  { key: "profile", label: "Profile", icon: User, Component: ProfileSection },
  { key: "security", label: "Password", icon: Lock, Component: SecuritySection },
  { key: "categories", label: "Categories", icon: Tags, Component: CategoriesSection },
];

export default function Settings() {
  const [params] = useSearchParams();
  const active = SECTIONS.find((s) => s.key === params.get("tab")) ?? SECTIONS[0];
  const { Component } = active;
  return (
    <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
      <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:flex-col">
        {SECTIONS.map(({ key, label, icon: Icon }) => (
          <Link key={key} to={key === "profile" ? "/settings" : `/settings?tab=${key}`} aria-current={key === active.key ? "page" : undefined}
            className={`flex h-10 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors ${key === active.key ? "bg-brand-soft text-brand-text" : "text-ink-soft hover:bg-surface-muted hover:text-ink"}`}>
            <Icon className="size-[18px]" aria-hidden="true" />{label}
          </Link>
        ))}
      </nav>
      <Card className="max-w-2xl p-6"><Component /></Card>
    </div>
  );
}
