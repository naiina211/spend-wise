export function Card({ as: Tag = "div", className = "", children, ...props }) {
  return <Tag className={`rounded-xl border border-line bg-surface shadow-card ${className}`} {...props}>{children}</Tag>;
}
