export function locationProblem(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  switch (code) {
    case 1:
      return "Acesso à localização negado. Permita a localização deste site no navegador e no sistema.";
    case 2:
      return "O dispositivo não conseguiu determinar sua posição. Confira os serviços de localização ou use um aparelho com GPS.";
    case 3:
      return "Tempo esgotado ao obter a posição. Tente novamente em um local com melhor sinal.";
    default:
      return "O navegador não conseguiu obter sua localização.";
  }
}

export function positionProblem(fix: GeolocationPosition, now: number) {
  if (!Number.isFinite(fix.coords.accuracy) || fix.coords.accuracy > 200)
    return "Precisão insuficiente. A margem de erro precisa ser de até 200 metros. Tente em um local com melhor sinal.";
  if (!Number.isFinite(fix.timestamp) || now - fix.timestamp > 20000 || fix.timestamp > now + 5000)
    return "A posição está desatualizada. Confira o relógio do dispositivo e tente novamente.";
  return "";
}
