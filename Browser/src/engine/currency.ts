export const roundRupees = (value: number): number => Math.round(value * 100) / 100;

export const formatRupees = (value: number): string => {
  const magnitude = Math.abs(value);
  const wholeRupees = Number.isInteger(magnitude);
  const cents = wholeRupees ? 0 : Math.round(magnitude * 100);
  const whole = (wholeRupees ? magnitude : Math.floor(cents / 100)).toString();
  const grouped = whole.length <= 3
    ? whole
    : `${whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${whole.slice(-3)}`;
  const fraction = cents % 100;
  return `${value < 0 ? "−" : ""}₹${grouped}${fraction ? "." + String(fraction).padStart(2, "0") : ""}`;
};
