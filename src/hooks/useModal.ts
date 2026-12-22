import { useLayoutEffect, useRef } from "react";

/** Native dialogs keep keyboard focus inside and make the background inert. */
export function useModal(open: boolean, onClose: () => void, view: string) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    const cancel = (event: Event) => { event.preventDefault(); close.current(); };
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(element => element.getClientRects().length && !element.closest('[hidden]'));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    dialog.addEventListener("keydown", trapFocus);
    dialog.addEventListener("cancel", cancel);
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.removeEventListener("keydown", trapFocus);
      dialog.removeEventListener("cancel", cancel);
      dialog.close();
      document.body.style.overflow = overflow;
      const target = previous?.isConnected && previous.getClientRects().length ? previous : document.getElementById("menu-toggle");
      target?.focus({ preventScroll: true });
    };
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const heading = ref.current?.querySelector<HTMLElement>("h2");
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    const content = ref.current?.querySelector<HTMLElement>(".auth-dialog");
    if (content) content.scrollTop = 0;
  }, [open, view]);
  return ref;
}
