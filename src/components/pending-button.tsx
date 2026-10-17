'use client'

import React, { useRef, useState } from 'react'
import { useFormStatus } from 'react-dom'

export interface PendingButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  /**
   * Explicit pending state controlled by caller (e.g. from useTransition).
   * Combined with form submission status (useFormStatus) and async onClick status.
   */
  pending?: boolean
  /**
   * Label shown alongside the spinner while the button is pending (e.g. "Saving…").
   */
  pendingLabel?: React.ReactNode
  /**
   * Click handler. If it returns a Promise, PendingButton automatically enters
   * its pending state until the Promise settles and prevents double-invocation.
   */
  onClick?: (
    event: React.MouseEvent<HTMLButtonElement>
  ) => void | Promise<unknown>
  children: React.ReactNode
}

export function PendingButton({
  pending = false,
  pendingLabel,
  onClick,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: PendingButtonProps) {
  const { pending: formPending } = useFormStatus()
  const [asyncPending, setAsyncPending] = useState(false)
  const inFlightRef = useRef(false)

  const isPending = Boolean(pending || (type === 'submit' && formPending) || asyncPending)
  const isDisabled = Boolean(disabled || isPending)

  function handleClick(event: React.MouseEvent<HTMLButtonElement>) {
    if (isDisabled || inFlightRef.current) {
      event.preventDefault()
      return
    }
    if (!onClick) return

    const result = onClick(event)
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      inFlightRef.current = true
      setAsyncPending(true)
      Promise.resolve(result).finally(() => {
        inFlightRef.current = false
        setAsyncPending(false)
      })
    }
  }

  return (
    <button
      {...rest}
      type={type}
      disabled={isDisabled}
      aria-busy={isPending ? 'true' : undefined}
      onClick={onClick ? handleClick : undefined}
      className={`inline-flex items-center justify-center gap-1.5 ${className}`}
    >
      {isPending ? (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            className="h-3.5 w-3.5 shrink-0 animate-spin motion-reduce:animate-none"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="3"
              className="opacity-25"
            />
            <path
              d="M4 12a8 8 0 018-8"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              className="opacity-90"
            />
          </svg>
          <span>{pendingLabel ?? children}</span>
        </>
      ) : (
        children
      )}
    </button>
  )
}
