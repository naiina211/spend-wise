import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";

/** Stand-in for a page that is built in a later step. It states plainly what it will do. */
export default function ComingSoon({ icon, title, description }) {
  return <Card><EmptyState icon={icon} title={`${title} is on its way`} description={description} /></Card>;
}
