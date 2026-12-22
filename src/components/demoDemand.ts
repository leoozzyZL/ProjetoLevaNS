// Fixed academic illustration around approximate reference points in Natal.
// These circles are not neighborhood boundaries, live demand or traffic data.
export const demandAreas = [
  { name: 'Tirol', level: 'Alta', tone: 'high', direction: 'right' as const, center: [-5.8118032, -35.2031385] as [number, number], radius: 1100, color: '#c66526', fill: '#fb923c', dash: undefined },
  { name: 'Lagoa Nova', level: 'Média', tone: 'mid', direction: 'left' as const, center: [-5.8226937, -35.2126403] as [number, number], radius: 1150, color: '#a38212', fill: '#f4ce4a', dash: '6 4' },
  { name: 'Praias urbanas', level: 'Baixa', tone: 'low', direction: 'top' as const, center: [-5.7789823, -35.194817] as [number, number], radius: 1000, color: '#26835a', fill: '#5ac68c', dash: '2 5' },
];
