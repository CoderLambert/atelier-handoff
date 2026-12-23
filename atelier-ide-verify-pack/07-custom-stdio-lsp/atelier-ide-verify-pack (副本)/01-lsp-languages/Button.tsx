export interface ButtonProps {
  readonly label: string;
  readonly disabled?: boolean;
}

export function DemoButton({ label, disabled = false }: ButtonProps) {
  return `<button disabled="${disabled}">${label}</button>`;
}
