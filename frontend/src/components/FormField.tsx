import type { InputHTMLAttributes } from 'react'
type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }
export function FormField({ label, error, id, ...props }: Props) {
  const inputId = id ?? props.name ?? label.toLowerCase()
  return <div className="field">
    <label htmlFor={inputId}>{label}</label>
    <input id={inputId} aria-invalid={!!error} aria-describedby={error ? `${inputId}-error` : undefined} {...props} />
    {error && <span className="field-error" id={`${inputId}-error`}>{error}</span>}
  </div>
}
