import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './FeedbackNotice.css';

type Props = { message: string; error?: boolean; onDismiss: () => void; returnFocus?: HTMLElement | null };

/** Placed outside the dialog's scrolling content so the notice never covers its controls. */
export default function FeedbackNotice({ message, error = false, onDismiss, returnFocus }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLElement>(null);
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  const [paused, setPaused] = useState(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const remaining = useRef(8000);
  useEffect(() => { setHost(anchor.current?.closest('dialog') ?? null); }, []);
  useEffect(() => {
    const update = () => setPaused(document.hidden || Boolean(card.current?.matches(':hover, :focus-within')));
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  useEffect(() => {
    if (error || paused) return;
    const started = performance.now();
    const timer = window.setTimeout(() => dismiss.current(), remaining.current);
    return () => { window.clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (performance.now() - started)); };
  }, [paused, error]);
  function close() {
    if (card.current?.contains(document.activeElement)) {
      const target = returnFocus?.isConnected && !returnFocus.matches(':disabled') ? returnFocus : host?.querySelector<HTMLElement>('h2');
      target?.focus({ preventScroll: true });
    }
    dismiss.current();
  }
  const notice = <section ref={card} className={`feedback-notice ${error ? 'feedback-notice-error' : ''}`} aria-label="Aviso da demonstração"
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(document.hidden || Boolean(card.current?.matches(':focus-within')))}
    onFocusCapture={() => setPaused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(document.hidden || event.currentTarget.matches(':hover')); }}>
    <span className="feedback-notice-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{error ? <><path d="M12 8v5m0 3h.01"/><circle cx="12" cy="12" r="9"/></> : <path d="m5 12 4 4L19 6"/>}</svg></span>
    <div className="feedback-notice-content" role={error ? 'alert' : 'status'} aria-atomic="true"><strong>{error ? 'Confira esta etapa' : 'Atualização da demonstração'}</strong><p>{message}</p></div>
    <button type="button" className="feedback-notice-close" aria-label="Fechar aviso" onClick={close}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
  </section>;
  return <><span ref={anchor} hidden/>{host ? createPortal(notice, host) : notice}</>;
}
