// Reads can be superseded by a user command, never by another timer tick.
export function journeyGate() {
  let current: AbortController | undefined;
  let writing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function clear() {
    clearTimeout(timer);
    current?.abort();
    current = undefined;
    writing = false;
  }
  function begin(write: boolean) {
    if (current && (writing || !write)) return;
    clear();
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 15000);
    current = controller;
    writing = write;
    return {
      signal: controller.signal,
      current: () => current === controller,
      finish() {
        if (current === controller) clear();
      },
    };
  }
  return { begin, clear };
}

export function watchJourney(read: () => void, lost: () => void, page = document, host = window) {
  const refresh = () => {
    if (!page.hidden) read();
  };
  const timer = host.setInterval(refresh, 5000);
  page.addEventListener("visibilitychange", refresh);
  host.addEventListener("pageshow", refresh);
  host.addEventListener("online", refresh);
  host.addEventListener("focus", refresh);
  host.addEventListener("offline", lost);
  return () => {
    host.clearInterval(timer);
    page.removeEventListener("visibilitychange", refresh);
    host.removeEventListener("pageshow", refresh);
    host.removeEventListener("online", refresh);
    host.removeEventListener("focus", refresh);
    host.removeEventListener("offline", lost);
  };
}

export function confirmJourney(
  command: string,
  ask = (message: string) => window.confirm(message),
) {
  switch (command) {
    case "cancel":
      return ask(
        "Cancelar esta corrida para os dois participantes? O pedido será encerrado sem cobrança.",
      );
    case "decline":
      return ask("Recusar este pedido? O passageiro terá que solicitar outra corrida de teste.");
    case "finish":
      return ask(
        "Já chegou ao destino? Concluir a corrida encerra o rastreamento e libera o Pix de teste para o passageiro.",
      );
    default:
      return true;
  }
}
