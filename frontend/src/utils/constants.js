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
