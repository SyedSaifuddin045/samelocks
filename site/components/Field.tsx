'use client'
import * as RadixSwitch from '@radix-ui/react-switch'
import { useId, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes } from 'react'

export function Field({ label, hint, action, error, errorId, ref, ...rest }: { label: string; hint?: ReactNode; action?: ReactNode; error?: ReactNode; errorId?: string; ref?: Ref<HTMLInputElement> } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="line-in"><input id={id} ref={ref} className="input" aria-describedby={[error && errorId, hint && `${id}h`].filter(Boolean).join(' ') || undefined} {...(error ? { 'aria-invalid': true } : {})} {...rest} />{action}</div>
    {error}
    {hint && <p className="hint" id={`${id}h`}>{hint}</p>}
  </div>
}
export function Select({ label, action, children, ...rest }: { label: string; action?: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId()
  return <div><label className="label" htmlFor={id}>{label}</label><div className="line-in"><select id={id} className="select" {...rest}>{children}</select>{action}</div></div>
}
export function Switch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return <div className="switch"><RadixSwitch.Root id={id} checked={checked} onCheckedChange={onChange}><RadixSwitch.Thumb /></RadixSwitch.Root><label htmlFor={id}>{label}</label></div>
}
export function Search({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <input className="search" type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} autoComplete="off" />
}
export function FileButton({ children, onFiles, accept }: { children: ReactNode; onFiles: (files: File[]) => void; accept?: string }) {
  return <label className="btn line file">{children}<input className="sr" type="file" multiple accept={accept} onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} /></label>
}
