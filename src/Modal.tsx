import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Modal({ title, children, close, wide = false }: {
  title: string; children: ReactNode; close: () => void; wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} className={wide ? 'wide' : ''}
      onCancel={close} onClick={event => { if (event.target === ref.current) close() }}>
      <div className="modal-body">
        <div className="section-head">
          <h2>{title}</h2>
          <button className="icon" aria-label="Zamknij" onClick={close}><X /></button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
