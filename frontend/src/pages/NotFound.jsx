import { Link } from "react-router-dom";
import { SearchX } from "lucide-react";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";

export default function NotFound() {
  return (
    <Card>
      <EmptyState icon={SearchX} title="We can't find that page" description="The link may be out of date, or the address may have a typo.">
        <Link to="/" className={buttonClass({ variant: "secondary" })}>Back to dashboard</Link>
      </EmptyState>
    </Card>
  );
}
