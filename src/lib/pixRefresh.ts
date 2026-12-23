// Only read status. A resumed tab must never issue a payment or request a new QR.
export function watchPixStatus(refresh: () => void, page = document, host = window) {
  let attempts = 0;
  const timer = host.setInterval(() => {
    refresh();
    if (++attempts >= 36) host.clearInterval(timer);
  }, 5000);
  const resume = () => {
    if (!page.hidden) refresh();
  };
  page.addEventListener("visibilitychange", resume);
  host.addEventListener("pageshow", resume);
  host.addEventListener("online", resume);
  host.addEventListener("focus", resume);
  return () => {
    host.clearInterval(timer);
    page.removeEventListener("visibilitychange", resume);
    host.removeEventListener("pageshow", resume);
    host.removeEventListener("online", resume);
    host.removeEventListener("focus", resume);
  };
}
