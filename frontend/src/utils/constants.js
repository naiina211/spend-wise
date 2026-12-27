export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "debit_card", label: "Debit card" },
  { value: "credit_card", label: "Credit card" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "upi", label: "UPI" },
  { value: "wallet", label: "Digital wallet" },
  { value: "other", label: "Other" },
];
export const paymentLabel = (value) => PAYMENT_METHODS.find((m) => m.value === value)?.label ?? value;

export const FREQUENCIES = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];
export const frequencyLabel = (value) => FREQUENCIES.find((f) => f.value === value)?.label ?? value;

// Must match the currencies the API accepts (backend Profile.CURRENCIES).
export const CURRENCIES = [
  { value: "USD", label: "US Dollar" }, { value: "EUR", label: "Euro" }, { value: "GBP", label: "British Pound" }, { value: "INR", label: "Indian Rupee" },
  { value: "JPY", label: "Japanese Yen" }, { value: "AUD", label: "Australian Dollar" }, { value: "CAD", label: "Canadian Dollar" },
  { value: "CHF", label: "Swiss Franc" }, { value: "CNY", label: "Chinese Yuan" }, { value: "SGD", label: "Singapore Dollar" }, { value: "AED", label: "UAE Dirham" },
];

export const CATEGORY_COLORS = [
  { name: "Slate", value: "#64748B" }, { name: "Red", value: "#EF4444" }, { name: "Orange", value: "#F97316" }, { name: "Amber", value: "#F59E0B" },
  { name: "Green", value: "#22C55E" }, { name: "Teal", value: "#14B8A6" }, { name: "Cyan", value: "#06B6D4" }, { name: "Blue", value: "#3B82F6" },
  { name: "Indigo", value: "#6366F1" }, { name: "Purple", value: "#A855F7" }, { name: "Pink", value: "#EC4899" }, { name: "Rose", value: "#F43F5E" },
];
