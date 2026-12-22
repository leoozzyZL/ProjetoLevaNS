import {DriverBalance,DriverBalanceRows} from './DriverBalance';
import { FormEvent, useEffect, useRef, useState } from 'react';
import RouteMap from './RouteMap';
import FeedbackNotice from './FeedbackNotice';
import { demandAreas } from './demoDemand';
import { RoleAction, Choice, Config, Role, Scenario, Trip, candidates, driverForAccount, normalizeDriverScenario, driverOfferBlockers, categories, drivers, initialScenario, isActive, ledger, money, quote, routes, routeForDestination, transitionForRole } from './demoScenario';
import './DemoJourney.css';

type CommunityOffer = { id: string; title: string; business: string; benefit: string; conditions: string; expires: string; active: boolean };
type Props = { scope: string; role: Role; offers: CommunityOffer[] };
const defaultChoice: Choice = { route: 0, category: 'Essencial', women: false, payment: 'Pix', cash: 0, coupon: false };
const id = () => crypto.randomUUID();
const pin = () => String(1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000);
function load(key: string, role?: Role): Scenario {
  try { const s = JSON.parse(localStorage.getItem(key) || 'null'); if (s?.version === 3 && Array.isArray(s.trips) && Array.isArray(s.tickets) && Array.isArray(s.audit)) return role === 'driver' ? normalizeDriverScenario(s) : s; } catch { /* Fresh scenario if stored data cannot be read. */ }
  return role === 'driver' ? normalizeDriverScenario(initialScenario()) : initialScenario();
}
const when = (at: string) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function Addresses({ trip }: { trip: { origin: string; destination: string } }) {
  return <div className="demo-route"><div><span>PARTIDA</span><p>{trip.origin}</p></div><div><span>CHEGADA</span><p>{trip.destination}</p></div></div>;
}
function Price({ value, driver = false, confirmed = true, cancelled = false }: { value: ReturnType<typeof quote>; driver?: boolean; confirmed?: boolean; cancelled?: boolean }) {
  if (cancelled) return <dl className="demo-price"><div><dt>Previsão antes do cancelamento</dt><dd>{money(driver ? value.net : value.total)}</dd></div><div className="demo-earning"><dt>{driver ? 'Ganho registrado' : 'Total a pagar'}</dt><dd>{money(0)}</dd></div></dl>;
  return <dl className="demo-price">
    <div><dt>Viagem {value.dynamic > 1 && `(demanda ×${value.dynamic.toLocaleString("pt-BR")})`}</dt><dd>{money(value.fare)}</dd></div>
    {driver ? <><div><dt>Comissão ({value.rate * 100}%)</dt><dd>− {money(value.commission)}</dd></div><div className="demo-earning"><dt>Ganho após comissão</dt><dd>{money(value.net)}</dd></div><div><dt>Total do passageiro</dt><dd>{money(value.total)}</dd></div></> : <><div><dt>Taxa de serviço</dt><dd>{money(value.fee)}</dd></div>{value.discount > 0 && <div><dt>Cupom A3 · custeado pela plataforma</dt><dd>− {money(value.discount)}</dd></div>}<div className="demo-earning"><dt>{confirmed ? 'Total confirmado' : 'Total previsto'}</dt><dd>{money(value.total)}</dd></div></>}
  </dl>;
}
export default function DemoJourney({ scope, role, offers }: Props) {
  const key = `levanos-demo-v4:${scope}:${role}`;
  const [state, setState] = useState<Scenario>(() => { try { if (localStorage.getItem(key)) return load(key, role); } catch { /* The storage warning is shown on the first mutation. */ } const old = load(`levanos-demo-v3:${scope}:shared`, role); return { ...old, tickets: old.tickets.filter(t => t.role === role) }; });
  const ref = useRef(state);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  const [feedbackSequence, setFeedbackSequence] = useState(0);
  const feedbackSource = useRef<HTMLElement | null>(null);
  const [storageWarning, setStorageWarning] = useState('');
  const [choice, setChoice] = useState<Choice>(defaultChoice);
  const [boardPin, setBoardPin] = useState('');
  const [view, setView] = useState(() => role === 'driver' ? state.documents === 'Aprovado' && state.selfie && state.online ? 'journey' : 'prepare' : state.current ? 'journey' : 'plan');
  const contentHeading = useRef<HTMLHeadingElement>(null);
  const previousView = useRef(view);
  useEffect(() => {
    if (previousView.current !== view) {
      contentHeading.current?.focus({ preventScroll: true });
      const dialog = contentHeading.current?.closest<HTMLElement>('.auth-dialog');
      if (dialog) dialog.scrollTop = 0;
    }
    previousView.current = view;
  }, [view]);
  const [theme, setTheme] = useState('auto');
  const [history, setHistory] = useState(false);
  const [legacy] = useState<{ id: string; origin: string; destination: string; status: string }[]>(() => { try { const old = JSON.parse(localStorage.getItem(`levanos-demo-v1:${scope}:rides`) || '[]'); return Array.isArray(old) ? old.filter(v => v && typeof v.id === 'string' && typeof v.origin === 'string' && typeof v.destination === 'string') : []; } catch { return []; } });
  const [contact, setContact] = useState(false);
  const [call, setCall] = useState(false);
  useEffect(() => { setFeedback(''); setContact(false); setCall(false); }, [role]);
  useEffect(() => {
    function sync(e: StorageEvent) { if (e.key === key) { const next = load(key, role); ref.current = next; setState(next); setFeedback('Demonstração atualizada pela outra aba deste navegador.'); setError(false); setFeedbackSequence(value => value + 1); feedbackSource.current = null; } }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key, role]);
  function send(action: RoleAction) {
    feedbackSource.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFeedbackSequence(value => value + 1);
    const result = transitionForRole(ref.current, role, action);
    setFeedback(result.message); setError(Boolean(result.error));
    if (result.state !== ref.current) {
      ref.current = result.state; setState(result.state);
      try { localStorage.setItem(key, JSON.stringify(result.state)); setStorageWarning(''); }
      catch { setStorageWarning('Armazenamento indisponível: os dados serão mantidos somente enquanto este painel estiver aberto.'); }
    }
    if (!result.error && action.type === 'finish') { setHistory(true); setView('earnings'); }
    return result;
  }
  const trip = state.trips.find(t => t.id === state.current);
  const active = state.trips.some(isActive);
  const preview = routes[choice.route];
  const driverPreview = routes[routeForDestination(state.destination, state.trips.length % routes.length)] ?? routes[0];
  const price = quote(state.config, choice);
  const driver = drivers.find(d => d.id === trip?.assigned);
  const eligible = trip?.status === 'Solicitada' ? candidates(state, trip) : [];
  const candidate = eligible[0];
  const offerBlockers = trip ? driverOfferBlockers(state, trip) : [];
  const destinationMismatch = Boolean(trip?.status === 'Solicitada' && state.destination !== 'Qualquer destino' && state.destination !== trip.zone);
  const operator = driverForAccount(state);
  const totals = ledger(state, operator.id);
  const frozen = trip && isActive(trip);
  const ownHistory = state.trips.filter(t => !isActive(t) && (t.assigned === operator.id || (!t.assigned && (!t.offeredTo || t.offeredTo === operator.id))));
  const lastDeclined = state.trips.find(t => t.status === 'Recusada' && t.offeredTo === operator.id);
  const community = offers.filter(o => o.active && o.expires >= new Date().toLocaleDateString('en-CA'));
  function request(type: 'request' | 'receive') { setBoardPin(''); setHistory(false); const result = send({ type, choice: type === 'receive' ? { ...defaultChoice, route: ref.current.trips.length % routes.length } : choice, id: id(), pin: pin() }); if (!result.error && (type === 'request' || ref.current.online)) setView('journey'); }
  function changeDestination(value: string) {
    const pending = ref.current.trips.find(item => item.id === ref.current.current && item.status === 'Solicitada');
    send({ type: 'destination', value });
    if (pending && value !== 'Qualquer destino' && pending.zone !== value) request('receive');
  }
  const payments = ['Pix', 'Cartão de crédito', 'Cartão de débito', 'Carteira demo', 'Dinheiro'];
  return <div className={`demo-journey theme-${theme}`}>
    <nav className="demo-toolnav" aria-label="Seções do seu painel">
      {(role === 'driver' ? [
        ['prepare', 'Preparar turno'], ['journey', 'Pedidos e mapa'], ['earnings', 'Ganhos e histórico'], ['support', 'Ajuda e segurança'], ['benefits', 'Benefícios'], ['admin', 'Configurações'],
      ] : [['plan', 'Planejar viagem'], ['journey', 'Minha viagem'], ['support', 'Ajuda e segurança'], ['benefits', 'Benefícios']]).map(([section, label]) => <button key={section} type="button" aria-pressed={view === section} onClick={() => { setView(section); setHistory(section === 'earnings'); }}>{label}</button>)}
    </nav>
    <div className="demo-task-content">
    <div className="demo-view-heading"><span className="demo-step">{role === 'driver' ? 'ÁREA DO MOTORISTA' : 'ÁREA DO PASSAGEIRO'}</span><h3 ref={contentHeading} tabIndex={-1}>{({ prepare: 'Prepare seu turno', plan: 'Planeje sua viagem', journey: role === 'driver' ? 'Pedidos e mapa' : 'Minha viagem', earnings: 'Ganhos e histórico', support: 'Ajuda e segurança', benefits: 'Benefícios da comunidade', admin: 'Configurações da simulação' } as Record<string, string>)[view]}</h3><p>{({ prepare: 'Conclua a verificação fictícia e abra seu turno.', plan: 'Escolha o trajeto e confira o valor antes de confirmar.', journey: role === 'driver' ? 'Confira o pedido, acompanhe o mapa e conduza a corrida fictícia.' : 'Acompanhe apenas sua viagem e as atualizações do motorista fictício.', earnings: 'Consulte seus resultados, viagens anteriores e repasses fictícios.', support: 'Converse sobre a viagem e teste os canais de proteção e atendimento.', benefits: 'Consulte as ofertas ilustrativas da comunidade.', admin: 'Ajustes acadêmicos deste cenário; não é um painel administrativo real.' } as Record<string, string>)[view]}</p></div>
    {feedback && <FeedbackNotice key={feedbackSequence} message={feedback} error={error} returnFocus={feedbackSource.current} onDismiss={() => setFeedback('')}/>}
    {storageWarning && <p role="alert">{storageWarning}</p>}
    {view === 'admin' && role === 'driver' ? <Admin state={state} send={send} /> : view === 'support' ? <Support role={role} state={state} send={send} /> : <>
      <details className="demo-guide" hidden={view !== 'prepare' && view !== 'plan'}><summary>Como testar seu perfil</summary>{role === 'passenger' ? <ol><li>Valide a identidade fictícia, escolha o trajeto e confirme.</li><li>Use Simular próxima etapa para receber o aceite, a chegada, o início e a conclusão do motorista fictício.</li><li>Confira o PIN, converse pelo chat, avalie e teste o suporte, sem sair do seu painel.</li></ol> : <ol><li>Envie os documentos fictícios e clique em Simular resultado da análise no próprio painel.</li><li>Simule a selfie e fique disponível.</li><li>Simule um pedido, aceite e avance até o embarque.</li><li>Simule o passageiro informando o PIN, digite-o, inicie e conclua o trajeto.</li><li>Confira seus ganhos, histórico e suporte.</li></ol>}</details>
      {role === 'passenger' ? <div className="demo-driver-grid demo-passenger-grid" hidden={view !== 'plan' && view !== 'journey'}>
        <section className="demo-section journey-stack" hidden={view !== 'plan'}><div className="passenger-plan-layout"><div className="passenger-plan-fields">
          <div className="journey-check"><strong>Identidade do passageiro</strong><p>{state.passengerVerified ? 'Validação fictícia aprovada · passageiro de exemplo, nota 4,9.' : 'Simule CPF, selfie e vínculo de pagamento sem fornecer nenhum dado real.'}</p><button className="auth-secondary" type="button" disabled={state.passengerVerified} onClick={() => send({ type: 'verify' })}>{state.passengerVerified ? 'Identidade fictícia validada' : 'Simular validação de identidade'}</button></div>
          <label className="auth-field"><span>Trajeto de exemplo em Natal</span><select disabled={active} value={choice.route} onChange={e => setChoice({ ...choice, route: Number(e.target.value) })}>{routes.map((r, i) => <option key={r.origin} value={i}>{r.origin.split(',')[0]} → {r.destination.split(',')[0]}</option>)}</select></label>
          <label className="auth-field"><span>Categoria</span><select disabled={active} value={choice.category} onChange={e => setChoice({ ...choice, category: e.target.value as Choice['category'] })}>{Object.keys(categories).map(name => <option key={name}>{name}</option>)}</select></label>
          <p className="demo-help">Essencial: 4 lugares. Mais espaço: até 6, fator 1,30. Pet: fator 1,15. Entrega leve: fator 1,10. Categorias e fatores são hipóteses acadêmicas.</p>
          <label className="journey-toggle"><input type="checkbox" disabled={active} checked={choice.women} onChange={e => setChoice({ ...choice, women: e.target.checked })}/>Preferir condutora mulher no pareamento fictício</label>
          <label className="auth-field"><span>Pagamento simulado</span><select disabled={active} value={choice.payment} onChange={e => setChoice({ ...choice, payment: e.target.value })}>{payments.map(p => <option key={p}>{p}</option>)}</select></label>
          <p className="demo-help">Nenhum cartão, chave Pix ou número de carteira é solicitado. O pagamento só será marcado como simulado na conclusão.</p>
          {choice.payment === 'Dinheiro' && <label className="auth-field"><span>Troco para quanto? (0 = valor exato)</span><input type="number" min="0" step="0.01" disabled={active} value={choice.cash} onChange={e => setChoice({ ...choice, cash: Number(e.target.value) })}/></label>}
          <label className="journey-toggle"><input type="checkbox" disabled={active || !state.config.coupon} checked={choice.coupon} onChange={e => setChoice({ ...choice, coupon: e.target.checked })}/>Usar cupom A3 · até R$ 2 de desconto {state.config.coupon ? '' : '(pausado na central)'}</label>


          {active && <p className="demo-help">Viagem em aberto: preço e escolhas estão preservados em Minha viagem.</p>}
          <button className="primary full" type="button" disabled={active || !state.passengerVerified} aria-describedby="passenger-request-help" onClick={() => request('request')}>Confirmar viagem fictícia</button><p id="passenger-request-help" className="demo-help">{active ? 'Você já tem uma viagem em aberto. Acompanhe as atualizações em Minha viagem.' : !state.passengerVerified ? 'Primeiro, clique em Simular validação de identidade no início deste formulário.' : 'Confira o trajeto e o valor. A confirmação cria apenas uma viagem fictícia no seu painel.'}</p>
</div><div className="passenger-plan-preview"><h4>Resumo do trajeto</h4>          {view === 'plan' && !frozen && <><Price value={price} confirmed={false}/><Addresses trip={preview}/><RouteMap showDemand key={`${preview.origin}:${preview.destination}`} origin={preview.origin} destination={preview.destination}/><p className="demo-trip-facts">{preview.km.toLocaleString('pt-BR')} km · {preview.minutes} min · espera de exemplo: 3 min após aceite</p><div className="journey-check"><strong>Encontro sugerido</strong><p>{preview.meeting}. Verifique o ambiente; não é uma certificação de segurança.</p></div></>}          <p className="demo-help">Premissa de teste: {money(state.config.perKm)}/km + {money(state.config.fee)} de taxa, com os fatores indicados. Estes preços e a demanda dinâmica não foram definidos como tarifas oficiais no plano de negócios.</p>{frozen && <div className="journey-check"><p>Você já tem uma viagem em aberto. Acompanhe o trajeto e o valor na seção Minha viagem.</p><button type="button" className="primary full" onClick={() => setView('journey')}>Ver minha viagem</button></div>}</div></div></section>
        <section className="demo-section journey-stack" hidden={view !== 'journey'}>
          {!trip ? <div className="demo-empty">Seu pedido e as atualizações do motorista fictício aparecerão aqui depois da confirmação.</div> : <>
            <div className="passenger-trip-layout"><div className="driver-route-column">{view === 'journey' && <TripSummary trip={trip} driver={false}/>}</div><div className="driver-action-column"><h4>Acompanhar viagem</h4><p className="demo-badge">{trip.status}</p>
            {trip.status === 'Solicitada' && <div className="journey-check"><strong>Procurando motorista fictício</strong><p>Simule a próxima etapa para receber a resposta de um condutor de exemplo. Você continua apenas no seu painel de passageiro.</p></div>}
            {driver && <div className="journey-check"><strong>{driver.name}</strong><p>{driver.car} · placa {driver.plate} · nota {driver.rating}</p><p>Embarque: {trip.meeting}</p></div>}
            {trip.status === 'Aceita' && <div className="journey-pin"><span>Seu PIN de embarque</span><strong>{trip.pin}</strong><p>Informe ao motorista somente no veículo correto. Na simulação, a confirmação de embarque é enviada pelo motorista fictício ao avançar as etapas.</p></div>}
            {['Aceita', 'Em andamento'].includes(trip.status) && <><Progress trip={trip}/><button className="auth-secondary full" type="button" onClick={() => send({ type: 'move' })}>Simular próxima atualização de posição</button><p className="demo-help">Este controle simula posições recebidas, sem GPS real.</p></>}
            {isActive(trip) && <><button className="primary full" type="button" onClick={() => send({ type: 'simulate-update' })}>Simular próxima etapa</button><p className="demo-help">Você recebe atualizações do motorista fictício, sem acessar os controles dele.</p></>}
            <Price value={trip.quote} cancelled={trip.status === 'Cancelada'}/><p><strong>Pagamento:</strong> {trip.payment} · {trip.paid ? 'liquidado na simulação' : trip.status === 'Cancelada' ? 'cancelado sem cobrança' : 'aguardando conclusão'}</p>
            {isActive(trip) && <div className="demo-actions"><button type="button" className="auth-secondary" onClick={() => send({ type: 'cancel' })}>Cancelar viagem fictícia</button></div>}
            {trip.status === 'Concluída' && <Rating key={`${trip.id}-passenger`} trip={trip} role={role} send={send}/>}
            </div></div>
          </>}
        </section>
      </div> : <>
        <div className="demo-metrics" hidden={view !== 'earnings'}><div><span>Viagens concluídas</span><strong>{totals.done.length}</strong></div><div><span>Ganho após comissão</span><strong>{money(totals.net)}</strong><small>Antes dos custos operacionais</small></div><div><span>Disponível para repasse fictício</span><strong>{money(Math.max(0,totals.balance))}</strong></div></div>
        <div className="demo-driver-grid demo-task-grid" hidden={!['prepare', 'journey', 'earnings'].includes(view)}>
          <section className="demo-section driver-prepare-layout" hidden={view !== 'prepare'}><DriverPreparation state={state} active={active} send={send} onRequest={() => request('receive')}/><div className="driver-prep-details"><h3>Seu turno</h3><p>Verificação acadêmica, sem envio de documentos reais.</p>            <p className="demo-badge">{state.online ? 'Disponível na demonstração' : 'Fora de operação'}</p><details className="demo-details"><summary>Ver documentos, selfie e disponibilidade</summary><div className="journey-stack">            <div className="journey-check"><strong>Documentos: {state.documents}</strong><p>Exemplos de CNH, documento do veículo e antecedentes. Não envie fotos nem dados pessoais.</p><button className="auth-secondary" type="button" disabled={['Em análise', 'Aprovado'].includes(state.documents)} onClick={() => send({ type: 'documents' })}>Simular envio de documentos</button>{state.documents === 'Em análise' && <button className="auth-secondary" type="button" onClick={() => send({ type: 'approve', approved: true })}>Simular resultado da análise</button>}<p className="demo-help">{state.documents === 'Em análise' ? 'Envio recebido. Simule o resultado da análise aqui para liberar a selfie.' : state.documents === 'Aprovado' ? 'Cadastro fictício aprovado. A próxima etapa é a checagem facial do turno.' : 'Envie os exemplos fictícios para começar a verificação.'}</p></div>
            <button type="button" className="auth-secondary full" disabled={state.documents !== 'Aprovado' || state.selfie} aria-describedby="selfie-requirements" onClick={() => send({ type: 'selfie' })}>{state.selfie ? 'Selfie fictícia aprovada' : 'Simular checagem facial do turno'}</button><p className="demo-help" id="selfie-requirements">{state.documents !== 'Aprovado' ? 'A selfie será liberada após enviar os documentos e simular o resultado da análise acima.' : state.selfie ? 'Checagem concluída neste turno. Ao encerrar o turno, será necessária uma nova selfie fictícia.' : 'Cadastro aprovado. Simule a selfie para liberar sua disponibilidade.'}</p>
            <button type="button" className="primary full" disabled={!state.online && (state.documents !== 'Aprovado' || !state.selfie)} aria-describedby="availability-requirements" onClick={() => send({ type: 'online' })}>{state.online ? 'Encerrar turno fictício' : 'Ficar disponível'}</button><p className="demo-help" id="availability-requirements">{state.online ? 'Seu turno está aberto para testar os pedidos. Encerrar o turno exigirá uma nova selfie para voltar.' : state.documents !== 'Aprovado' ? 'Conclua o envio e a análise dos documentos para continuar.' : !state.selfie ? 'Conclua a selfie fictícia acima para ficar disponível.' : 'Tudo pronto. Clique em Ficar disponível para abrir seu turno.'}</p>
</div></details>            <label className="auth-field"><span>Aparência para direção</span><select value={theme} onChange={e => setTheme(e.target.value)}><option value="auto">Automática pelo dispositivo</option><option value="light">Clara</option><option value="dark">Noturna</option></select></label><button type="button" className="auth-secondary full" onClick={() => { setHistory(false); setView('journey'); }}>Ir para pedidos e mapa</button></div></section>
          <section className="demo-section journey-stack" hidden={view !== 'journey' && view !== 'earnings'}>{view === 'earnings' && <h3>Seu histórico de corridas</h3>}<div className="driver-order-tools" hidden={view !== 'journey'}>            <label className="auth-field"><span>Destino definido · filtrar ofertas</span><select value={state.destination} onChange={e => changeDestination(e.target.value)} aria-describedby="driver-destination-help">{['Qualquer destino', 'Tirol', 'Lagoa Nova', 'Praias urbanas'].map(z => <option key={z}>{z}</option>)}</select></label>            <button className="primary full" type="button" disabled={state.documents !== 'Aprovado' || !state.selfie || !state.online || (active && trip?.status !== 'Solicitada')} aria-describedby="driver-request-help" onClick={() => request('receive')}>Simular recebimento de pedido</button>
            <p id="driver-request-help" className={state.online && (!active || trip?.status === 'Solicitada') ? "sr-only" : "demo-help"}>{!state.online ? 'Conclua as etapas de preparação e fique disponível para receber um pedido.' : active ? 'Já existe um pedido no painel. Responda, conclua ou cancele antes de começar outro.' : `Próximo exemplo: ${driverPreview.origin.split(',')[0]} → ${driverPreview.destination.split(',')[0]}, com Pix. Confira a oferta antes de aceitar.`}</p><details className="demo-details"><summary>Sobre o filtro e a demanda ilustrativa</summary><p id="driver-destination-help" className="demo-help">{trip && ['Aceita', 'Em andamento'].includes(trip.status) ? 'Este filtro vale para os próximos pedidos. O mapa continua mostrando a corrida que você já aceitou.' : 'Ao mudar a região, um pedido ainda sem aceite é substituído por outro compatível, sem cobrança. O mapa e o valor acompanham o novo trajeto.'}</p>            <Demand demand={state.config.demand}/></details></div>
            <div className="demo-subnav" hidden><button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>Pedido atual</button><button type="button" aria-pressed={history} onClick={() => setHistory(true)}>Histórico ({ownHistory.length})</button></div>
            {history ? <div className="demo-card-list">{legacy.length > 0 && <details className="demo-details"><summary>Registros da demonstração anterior ({legacy.length})</summary><p>Preservados neste navegador. Não integram os ganhos do novo cenário compartilhado.</p>{legacy.map(v => <article key={v.id}><strong>{v.status}</strong><Addresses trip={v}/></article>)}</details>}{ownHistory.map(t => <article key={t.id} className="demo-ride"><strong>{t.status === 'Recusada' ? 'Recusada por você · encaminhamento simulado' : t.status}</strong><Addresses trip={t}/><p>Ganho: {money(t.status === 'Concluída' ? t.quote.net : 0)} · {t.payment}</p><small>Referência {t.id.slice(0, 8)}</small></article>)}{!ownHistory.length && <p className="demo-empty">Conclua ou cancele um pedido para ver o histórico.</p>}</div> : !trip ? <><p className="demo-empty">{lastDeclined ? 'Pedido recusado. Você continua disponível para novas solicitações. O encaminhamento a outros motoristas é simulado e acontece fora deste painel.' : state.online ? 'Você está disponível para receber solicitações fictícias.' : 'Conclua as etapas de Preparar turno para ficar disponível.'} Clique em Simular recebimento de pedido para receber uma nova oferta.</p></> : <>
              <div className="driver-order-content"><div className="driver-route-column">{view === 'journey' && <TripSummary trip={trip} driver/>}</div><div className="driver-action-column"><strong className="demo-badge">{trip.status}</strong>
<details className="demo-details driver-match-details"><summary>Passageiro e pareamento</summary>              <p><strong>Passageiro fictício:</strong> Marina · nota 4,9 · identidade de exemplo validada</p>
              {trip.status === 'Solicitada' && <div className="journey-check"><strong>{candidate ? 'Pedido disponível para seu perfil' : 'Nenhum candidato elegível'}</strong><p>{candidate ? `${candidate.pickup.toLocaleString('pt-BR')} km até o embarque · espera fictícia 3 min. Oferta exclusiva deste cenário da sua conta.` : 'Confira o motivo abaixo. Você pode limpar o filtro ou simular o recebimento de um novo pedido.'}</p><p>Pareamento: proximidade + categoria + preferência por condutora + destino. Não utiliza GPS real.</p></div>}
              {driver && <p>Condutor selecionado: {driver.name}</p>}
</details>
              <Price value={trip.quote} driver cancelled={trip.status === 'Cancelada'}/>
              {trip.status === 'Solicitada' && offerBlockers.length > 0 && <div className="journey-check" id="driver-offer-blockers" role="status"><strong>Para aceitar ou recusar este pedido</strong><ul>{offerBlockers.map(reason => <li key={reason}>{reason}</li>)}</ul>{destinationMismatch && <button className="auth-secondary" type="button" onClick={() => send({ type: 'destination', value: 'Qualquer destino' })}>Limpar filtro de destino</button>}</div>}
              <div className="demo-actions">
                {trip.status === 'Solicitada' && <><button className="primary" type="button" disabled={offerBlockers.length > 0} aria-describedby={offerBlockers.length ? 'driver-offer-blockers' : undefined} onClick={() => send({ type: 'accept' })}>Aceitar corrida</button><button className="auth-secondary" type="button" disabled={offerBlockers.length > 0} aria-describedby={offerBlockers.length ? 'driver-offer-blockers' : undefined} onClick={() => send({ type: 'decline' })}>Recusar pedido</button></>}
                {['Aceita', 'Em andamento'].includes(trip.status) && <button className="primary" type="button" disabled={trip.status === 'Aceita' ? trip.pickup === 100 : trip.progress === 100} onClick={() => send({ type: 'move' })}>{trip.status === 'Aceita' ? 'Simular deslocamento ao embarque' : 'Avançar percurso fictício'}</button>}
              </div>
              <p className="demo-help">A taxa de serviço não integra o ganho. Cupons são custeados pela plataforma e não reduzem o ganho do motorista.</p>
              <p><strong>Pagamento:</strong> {trip.payment}{trip.payment === 'Dinheiro' ? trip.cash ? ` · troco para ${money(trip.cash)}: ${money(trip.cash - trip.quote.total)}` : ' · valor exato' : ' · sem cobrança real'}</p>
              {['Aceita', 'Em andamento'].includes(trip.status) && <><Progress trip={trip}/><div className="demo-actions"><a className="auth-secondary" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(trip.origin)}&destination=${encodeURIComponent(trip.destination)}&travelmode=driving`}>Ver no Google Maps</a><a className="auth-secondary" target="_blank" rel="noopener noreferrer" href={`https://waze.com/ul?q=${encodeURIComponent(trip.status === 'Aceita' ? trip.origin : trip.destination)}&navigate=yes`}>Abrir destino no Waze</a></div><p className="demo-help">Mapas externos abrem em outra aba e dependem da internet. Não acompanham esta simulação.</p></>}
              {trip.status === 'Aceita' && <form className="journey-stack" onSubmit={e => { e.preventDefault(); send({ type: 'start', pin: boardPin }); }}><label className="auth-field"><span>PIN informado pelo passageiro</span><input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={boardPin} autoComplete="off" onChange={e => setBoardPin(e.target.value.replace(/\D/g, ''))}/></label><button className="primary full" disabled={trip.pickup < 100} aria-describedby="driver-start-help" type="submit">Validar PIN e iniciar corrida</button>{trip.pickup === 100 && <div className="journey-check"><button type="button" className="auth-secondary" onClick={() => send({ type: 'simulate-pin' })}>Simular passageiro informando o PIN</button>{trip.chat.some(m => m.role === 'passenger' && m.text === `Meu PIN fictício de embarque é ${trip.pin}.`) && <p role="status">Passageiro fictício informou: <strong>{trip.pin}</strong></p>}</div>}<p id="driver-start-help" className="demo-help">Simule a chegada antes de iniciar. Peça o PIN ao passageiro fictício pelo botão de simulação. Um PIN incorreto continua bloqueando o início.</p></form>}
              {trip.status === 'Em andamento' && <><p id="driver-finish-help" className="demo-help">{trip.progress < 100 ? 'Avance o percurso fictício até 100% para liberar a conclusão.' : 'Percurso concluído. Finalize a corrida para registrar o pagamento e seus ganhos fictícios.'}</p><button className="primary full" type="button" disabled={trip.progress < 100} aria-describedby="driver-finish-help" onClick={() => send({ type: 'finish' })}>Concluir corrida fictícia</button></>}
              {['Aceita', 'Em andamento'].includes(trip.status) && <button className="auth-secondary full" type="button" onClick={() => send({ type: 'cancel' })}>Cancelar corrida simulada</button>}
              {trip.status === 'Concluída' && <><p className="demo-complete">Viagem concluída e pagamento simulado registrado uma vez.</p><Rating key={`${trip.id}-driver`} role={role} trip={trip} send={send}/></>}
              </div></div>
            </>}
          </section>
        </div>
        <section className="demo-section journey-stack journey-finance" hidden={view !== 'earnings'}><span className="demo-step">FINANÇAS</span><h3>Seus ganhos, sem surpresa</h3><p>{operator.name} · apenas suas viagens e seus ganhos fictícios. Recusar um pedido mantém sua identidade e seu saldo.</p><dl className="demo-price"><div><dt>Ganhos após comissão</dt><dd>{money(totals.net)}</dd></div><div><dt>Dinheiro já recebido do passageiro</dt><dd>− {money(totals.cash)}</dd></div><div><dt>Saques fictícios anteriores</dt><dd>− {money(totals.withdrawn)}</dd></div><DriverBalanceRows balance={totals.balance}/></dl><DriverBalance balance={totals.balance}/><p className="demo-help">Combustível, manutenção e impostos não estão descontados. {totals.bonus}.</p><button type="button" className="primary" disabled={totals.balance <= 0} onClick={() => send({ type: 'withdraw', driver: operator.id })}>Simular saque Pix do saldo</button>{state.withdrawals.filter(w => w.driver === operator.id).map(w => <p key={w.id}>Repasse fictício registrado: {money(w.amount)}</p>)}</section>
      </>}
      <section className="demo-section journey-stack journey-finance" hidden={view !== 'benefits'}><h3>Benefícios da comunidade</h3><p>Benefícios ilustrativos disponíveis para consulta neste cenário. Pausar ou expirar uma oferta a retira desta vitrine. Estes benefícios não alteram automaticamente o preço da viagem.</p>{!community.length && <p className="demo-empty">Nenhum benefício disponível neste cenário. A gestão de ofertas pertence às contas de parceiros.</p>}<div className="demo-offer-grid">{community.map(o => <article key={o.id} className="demo-offer"><h4>{o.title}</h4><p>{o.business}</p><div className="demo-benefit">{o.benefit}</div><p>{o.conditions}</p><p>Válida até {o.expires.split('-').reverse().join('/')}</p></article>)}</div></section>

    </>}
      {view === 'support' && trip && <section className="demo-section journey-stack journey-communication"><h3>Conversa e proteção da viagem</h3><p>As mensagens são enviadas pelo perfil da sua conta. Use a resposta simulada para representar o outro participante, sem acessar o painel dele.</p>
        {['Aceita', 'Em andamento'].includes(trip.status) ? <>
          <Chat key={`${trip.id}-${role}`} trip={trip} role={role} send={send}/>
          <div className="demo-actions"><button className="auth-secondary" type="button" onClick={() => setCall(v => !v)}>{call ? 'Encerrar chamada fictícia' : 'Simular chamada protegida'}</button><button className="auth-secondary" type="button" onClick={() => { send({ type: 'share' }); setContact(true); }}>Compartilhar acompanhamento fictício</button><button className="journey-danger" type="button" onClick={() => send({ type: 'incident', kind: `Pedido de ajuda pelo ${role === 'passenger' ? 'passageiro' : 'motorista'} · SIMULAÇÃO`, id: id() })}>Testar botão de ajuda · simulação</button></div>
          {call && <p className="journey-feedback" role="status">Chamada fictícia conectada · identificadores protegidos. Sem áudio, VoIP real ou exposição de telefones.</p>}
          {contact && state.shared === trip.id && <div className="journey-check" role="status"><strong>Visão do contato de confiança · fictícia</strong><p>{trip.status} · {driver?.name} · {driver?.plate}</p><Addresses trip={trip}/><p>Progresso: {trip.status === 'Aceita' ? `aproximação ${trip.pickup}%` : `${trip.progress}% do trajeto`}. Este cartão acompanha as atualizações neste painel. Não gera link público.</p><button className="auth-secondary" type="button" onClick={() => setContact(false)}>Fechar visão do contato</button></div>}
        </> : <p className="demo-help">Chat, chamada e acompanhamento ficam disponíveis entre o aceite e a conclusão. Nenhum telefone pessoal é exibido.</p>}
        {state.alerts.filter(a => a.trip === trip.id).map(a => <p key={a.id} className="journey-feedback">{a.text} · {a.resolved ? 'Revisado pela central fictícia' : 'Pendente na central fictícia'}</p>)}
        <details className="demo-details"><summary>Registro da viagem</summary><ol>{trip.events.map((e, i) => <li key={i}>{when(e.at)} · {e.text}</li>)}</ol></details>
      </section>}
    </div>
  </div>;
}
function DriverPreparation({ state, active, send, onRequest }: { state: Scenario; active: boolean; send: (action: RoleAction) => void; onRequest: () => void }) {
  const approved = state.documents === 'Aprovado';
  const submitted = approved || state.documents === 'Em análise';
  const steps = [
    { title: 'Documentos', done: submitted, text: 'Envie os exemplos de documentos para iniciar.', action: () => send({ type: 'documents' }), button: 'Enviar documentos fictícios' },
    { title: 'Análise', done: approved, text: 'Receba o resultado fictício aqui, sem sair do seu painel.', action: () => send({ type: 'approve', approved: true }), button: 'Receber resultado da análise' },
    { title: 'Selfie', done: state.selfie, text: 'A aprovação liberou a checagem facial fictícia do turno.', action: () => send({ type: 'selfie' }), button: 'Confirmar selfie fictícia' },
    { title: 'Disponibilidade', done: state.online, text: 'Abra seu turno para responder aos pedidos de exemplo.', action: () => send({ type: 'online' }), button: 'Ficar disponível' },
    { title: 'Pedido', done: active, text: 'Receba um pedido e confira trajeto, comissão e ganho antes de decidir.', action: onRequest, button: 'Receber pedido fictício' },
  ];
  const next = steps.findIndex(step => !step.done);
  const current = steps[next];
  return <section className="driver-preparation" aria-label="Etapas para dirigir">
    <h4>Seu próximo passo</h4>
    <p className="driver-step-current">{current ? `Etapa ${next + 1} de ${steps.length} · ${current.title}` : 'Preparação concluída'}</p>
    <p role="status">{current ? current.text : 'Seu turno está preparado. Acompanhe o pedido em Pedidos e corridas.'}</p>
    {current && <button className="primary full" type="button" onClick={current.action}>{current.button}</button>}
    <details className="driver-steps-details"><summary>Ver etapas do turno</summary>    <ol>{steps.map((step, index) => <li key={step.title} className={step.done ? 'is-done' : index === next ? 'is-current' : ''} aria-current={index === next ? 'step' : undefined}><span aria-hidden="true">{step.done ? '✓' : index + 1}</span><div><strong>{step.title}</strong><small>{step.done ? 'Concluído' : index === next ? 'Faça agora' : 'Próxima etapa'}</small></div></li>)}</ol></details>
    <small>Todas as etapas são fictícias. Não envie documentos ou fotos reais.</small>
  </section>;
}
function tripNextStep(trip: Trip, driver: boolean) {
  switch (trip.status) {
    case 'Solicitada': return driver ? 'Confira os requisitos, o trajeto e o ganho. Depois, aceite ou recuse o pedido.' : 'Clique em Simular próxima etapa para receber o aceite do motorista fictício.';
    case 'Aceita': return driver
      ? trip.pickup < 100 ? 'Simule o deslocamento até chegar ao embarque. O início só será liberado após a chegada e o PIN correto.' : 'Simule o passageiro informando o PIN, digite os quatro números e inicie a corrida.'
      : trip.pickup < 100 ? 'Acompanhe a aproximação pelo controle Simular próxima etapa. Confira o veículo e seu PIN.' : 'Você chegou à etapa de embarque. Confira o PIN e simule a próxima etapa para receber a confirmação de início.';
    case 'Em andamento': return driver
      ? trip.progress < 100 ? 'Avance o percurso fictício até 100%. Depois, conclua a corrida.' : 'Clique em Concluir corrida fictícia para registrar os ganhos e o histórico.'
      : 'Use Simular próxima etapa para receber as atualizações do percurso e a conclusão do motorista fictício.';
    case 'Concluída': return driver ? 'O ganho foi registrado no histórico e nas finanças. Você pode avaliar o passageiro fictício.' : 'O pagamento foi registrado na simulação. Avalie sua experiência abaixo.';
    default: return 'Viagem encerrada sem cobrança. Você pode começar uma nova simulação.';
  }
}
function TripSummary({ trip, driver }: { trip: Trip; driver: boolean }) {
  const progress = ['Solicitada', 'Aceita', 'Em andamento', 'Concluída'];
  return <>
    <Addresses trip={trip}/>
    <RouteMap showDemand key={`${trip.id}:${trip.origin}:${trip.destination}`} origin={trip.origin} destination={trip.destination} vehicleProgress={['Aceita', 'Em andamento', 'Concluída'].includes(trip.status) ? trip.status === 'Aceita' ? 0 : trip.progress : undefined}/>
    <details className="demo-details trip-extra-details"><summary>Etapas e detalhes da viagem</summary><div className="journey-stack">
      <div className="trip-status-summary" role="status" aria-atomic="true"><strong>{trip.status}</strong><p>{tripNextStep(trip, driver)}</p></div>
      <div className="demo-card-heading"><strong>{trip.category}</strong><span>Ref. {trip.id.slice(0, 8)}</span></div>
      <ol className="demo-timeline">{progress.map((v, i) => <li className={i <= progress.indexOf(trip.status) ? 'reached' : ''} aria-current={v === trip.status ? 'step' : undefined} key={v}><span>{i + 1}</span>{v}</li>)}</ol>
      <dl className="trip-at-a-glance"><div><dt>Distância</dt><dd>{trip.km.toLocaleString('pt-BR')} km</dd></div><div><dt>Tempo de trajeto</dt><dd>{trip.minutes} min</dd></div><div><dt>{driver ? 'Ganho após comissão' : 'Total com taxa'}</dt><dd>{money(trip.status === 'Cancelada' ? 0 : driver ? trip.quote.net : trip.quote.total)}</dd></div><div><dt>Pagamento fictício</dt><dd>{trip.payment}</dd></div></dl>
      <p className="demo-help">Valores, distância e tempo fixados para o cenário acadêmico. {driver ? 'O ganho não inclui a taxa de serviço nem desconta seus custos operacionais. O PIN deve ser informado pelo passageiro no embarque.' : 'O total inclui a taxa de serviço e o desconto do cupom, quando aplicado.'}</p>
    </div></details>
  </>;
}

function Progress({ trip }: { trip: Trip }) {
  const value = trip.status === 'Aceita' ? trip.pickup : trip.progress;
  return <div className="journey-progress"><p className="journey-progress-label">{trip.status === 'Aceita' ? 'Aproximação fictícia do embarque' : 'Percurso fictício'} · {value}%</p><progress aria-label={trip.status === "Aceita" ? "Aproximação fictícia do embarque" : "Percurso fictício"} max="100" value={value}/><p>{trip.status === 'Aceita' ? value === 100 ? 'Chegou ao embarque. Confira veículo e PIN.' : `Chegada estimada: ${Math.ceil(3 * (1 - value / 100))} min fictícios.` : `Tempo restante: ${Math.ceil(trip.minutes * (1 - value / 100))} min fictícios.`} Sem GPS real.</p></div>;
}
function Chat({ trip, role, send }: { trip: Trip; role: Role; send: (a: RoleAction) => void }) {
  const [text, setText] = useState('');
  return <div className="journey-chat"><h4>Chat interno fictício</h4><button className="auth-secondary" type="button" onClick={() => send({ type: 'simulate-chat-reply' })}>Simular resposta recebida</button><div className="journey-chat-log" role="log" aria-label="Mensagens da viagem">{!trip.chat.length && <p>Nenhuma mensagem. Use uma resposta rápida ou escreva abaixo.</p>}{trip.chat.map((m, i) => <p key={i} className={m.role === role ? 'mine' : ''}><strong>{m.role === 'passenger' ? 'Passageiro' : 'Motorista'} · {when(m.at)}</strong><span>{m.text}</span></p>)}</div><div className="demo-actions">{(role === 'passenger' ? ['Estou no ponto de encontro.', 'Estou chegando.'] : ['Cheguei ao embarque.', 'Pode confirmar o veículo?']).map(t => <button key={t} type="button" className="auth-secondary" onClick={() => send({ type: 'message', role, text: t })}>{t}</button>)}</div><form className="journey-stack" onSubmit={e => { e.preventDefault(); if (text.trim()) { send({ type: 'message', role, text }); setText(''); } }}><label className="auth-field"><span>Mensagem como {role === 'passenger' ? 'passageiro' : 'motorista'}</span><input maxLength={300} required value={text} onChange={e => setText(e.target.value)}/></label><button className="primary" type="submit">Enviar mensagem fictícia</button></form></div>;
}
function Rating({ trip, role, send }: { trip: Trip; role: Role; send: (a: RoleAction) => void }) {
  const [stars, setStars] = useState(5); const [tags, setTags] = useState<string[]>([]);
  const saved = trip.ratings[role];
  return <div className="journey-rating"><h4>Avaliar {role === 'passenger' ? 'motorista' : 'passageiro'}</h4>{saved ? <p role="status">Sua avaliação: {saved.stars}/5 · {saved.tags.join(', ') || 'sem critérios adicionais'}. Para contestar, abra Ajuda e segurança.</p> : <form className="journey-stack" onSubmit={e => { e.preventDefault(); send({ type: 'rate', role, stars, tags }); }}><label className="auth-field"><span>Nota</span><select value={stars} onChange={e => setStars(Number(e.target.value))}>{[5, 4, 3, 2, 1].map(v => <option value={v} key={v}>{v} de 5 estrelas</option>)}</select></label><div className="journey-tags">{(role === 'passenger' ? ['Limpeza', 'Direção', 'Pontualidade', 'Cordialidade'] : ['Pontualidade', 'Respeito', 'Embarque', 'Cordialidade']).map(tag => <label key={tag}><input type="checkbox" checked={tags.includes(tag)} onChange={e => setTags(e.target.checked ? [...tags, tag] : tags.filter(t => t !== tag))}/>{tag}</label>)}</div><button type="submit" className="primary">Registrar avaliação</button></form>}</div>;
}
function Demand({ demand }: { demand: Config['demand'] }) {
  return <div className="journey-demand"><h4>Demanda ilustrativa em Natal</h4><div className="journey-heat" aria-label="Mapa esquemático de demanda, sem GPS">{demandAreas.map(area => <span key={area.name} className={`heat-${area.tone}`}>{area.name}<br/>{area.level}</span>)}</div><p>Esquema fictício, sem dados de mercado. Cenário tarifário: {demand}. A central simula a relação oferta/demanda: normal ×1, alta ×1,25, pico ×1,50. Limite demonstrativo: ×1,50.</p></div>;
}
function Support({ role, state, send }: { role: Role; state: Scenario; send: (a: RoleAction) => void }) {
  const [reason, setReason] = useState('Objeto esquecido'); const [text, setText] = useState('');
  return <div className="demo-driver-grid"><section className="demo-section journey-stack"><h3>Ajuda para {role === 'passenger' ? 'passageiro' : 'motorista'}</h3><p>Fila de atendimento humano simulada. Use o retorno fictício para testar o atendimento sem acessar controles da equipe. Não há atendimento real conectado.</p><form className="journey-stack" onSubmit={e => { e.preventDefault(); if (text.trim()) { send({ type: 'ticket', role, reason, text, id: id() }); setText(''); } }}><label className="auth-field"><span>Assunto</span><select value={reason} onChange={e => setReason(e.target.value)}>{['Objeto esquecido', 'Pagamento', 'Segurança', 'Contestar avaliação', 'Outra dúvida'].map(v => <option key={v}>{v}</option>)}</select></label><label className="auth-field"><span>Descrição fictícia (sem dados pessoais)</span><textarea required rows={4} maxLength={500} value={text} onChange={e => setText(e.target.value)}/></label><button className="primary" type="submit">Abrir protocolo fictício</button></form><h4>Monitoramento simulado</h4><p>Teste alertas durante uma viagem aceita ou em andamento. A detecção é acionada manualmente pela banca, sem monitoramento real.</p><div className="demo-actions">{['Parada longa não prevista', 'Desvio de rota'].map(kind => <button className="auth-secondary" key={kind} type="button" onClick={() => send({ type: 'incident', id: id(), kind: `${kind} · SIMULAÇÃO` })}>Simular {kind.toLowerCase()}</button>)}</div></section><section className="demo-section journey-stack"><h3>Meus protocolos</h3>{!state.tickets.some(t => t.role === role) && <p className="demo-empty">Nenhum protocolo deste perfil.</p>}{state.tickets.filter(t => t.role === role).map(t => <article className="demo-ride" key={t.id}><strong>{t.reason} · {t.status}</strong><p>Protocolo {t.id.slice(0, 8)} {t.trip && `· viagem ${t.trip.slice(0, 8)}`}</p><p>{t.text}</p><p className="journey-reply">{t.reply || 'Aguardando resposta da central fictícia.'}</p>{t.status !== 'Resolvido' && <button className="auth-secondary" type="button" onClick={() => send({ type: 'simulate-support', id: t.id })}>Simular retorno do atendimento</button>}</article>)}</section></div>;
}
function Admin({ state, send }: { state: Scenario; send: (a: RoleAction) => void }) {
  const [config, setConfig] = useState(state.config);
  const [reply, setReply] = useState<Record<string, string>>({});
  const l = ledger(state);
  return <div className="journey-admin journey-stack"><aside className="demo-notice"><strong>Configurações da sua simulação de motorista</strong><p>Configurações de apresentação restritas ao cenário local do motorista. Não é um painel administrativo de produção e não concede privilégios no Supabase.</p></aside>
    <section className="demo-section journey-stack"><h3>Tarifas e campanhas de teste · Natal/RN</h3><p>Configuração apenas acadêmica, sem alterar a oferta pública nem o plano de negócios. Cada pedido preserva as condições do momento da confirmação.</p><form className="journey-stack" onSubmit={(e: FormEvent) => { e.preventDefault(); send({ type: 'settings', config }); }}><div className="demo-field-grid"><label className="auth-field"><span>Premissa R$/km</span><input type="number" min="0.01" max="10" step="0.01" required value={config.perKm} onChange={e => setConfig({ ...config, perKm: Number(e.target.value) })}/></label><label className="auth-field"><span>Taxa de serviço R$</span><input type="number" min="0" max="5" step="0.01" required value={config.fee} onChange={e => setConfig({ ...config, fee: Number(e.target.value) })}/></label><label className="auth-field"><span>Comissão do motorista</span><select value={config.rate} onChange={e => setConfig({ ...config, rate: Number(e.target.value) })}><option value="0">Fundador · 0% nos 90 dias propostos</option><option value="0.03">Após isenção · 3% inicial proposto</option></select></label><label className="auth-field"><span>Cenário de oferta e demanda</span><select value={config.demand} onChange={e => setConfig({ ...config, demand: e.target.value as Config['demand'] })}><option value="normal">Equilibrado · ×1</option><option value="alta">Alta demanda · ×1,25</option><option value="pico">Pico · ×1,50 (limite)</option></select></label></div><label className="journey-toggle"><input type="checkbox" checked={config.coupon} onChange={e => setConfig({ ...config, coupon: e.target.checked })}/>Cupom A3 ativo · plataforma cobre até R$ 2 por viagem</label><button type="submit" className="primary">Salvar premissas da demonstração</button></form></section>
    <section className="demo-section journey-stack"><h3>Conferência financeira</h3><p>Apenas viagens concluídas entram no cálculo. Cancelamentos e recusas não geram receita.</p><dl className="demo-price"><div><dt>Total pago pelos passageiros (simulado)</dt><dd>{money(l.done.reduce((v, t) => v + t.quote.total, 0))}</dd></div><div><dt>Ganhos dos motoristas</dt><dd>{money(l.net)}</dd></div><div><dt>Plataforma: taxas + comissões − cupons</dt><dd>{money(l.done.reduce((v, t) => v + t.quote.fee + t.quote.commission - t.quote.discount, 0))}</dd></div></dl><p className="demo-help">Os valores são brutos e fictícios. Receita da plataforma pode ser negativa em campanha subsidiada. Saques alteram o saldo de repasse, sem criar novos ganhos.</p></section>
    <section className="demo-section journey-stack"><h3>Segurança e auditoria de ocorrências</h3>{!state.alerts.length && <p className="demo-empty">Sem alertas. Teste ajuda, parada longa ou desvio durante uma viagem.</p>}{state.alerts.map(a => <article className="demo-ride" key={a.id}><strong>{a.text}</strong><p>Viagem {a.trip.slice(0, 8)} · {a.resolved ? 'Revisado' : 'Aguardando revisão'}</p><button className="auth-secondary" type="button" disabled={a.resolved} onClick={() => send({ type: 'resolve', id: a.id })}>Registrar revisão do alerta</button></article>)}<p className="demo-help">Validação de PIN, bloqueios de etapa e registro de eventos demonstram barreiras contra fraude. Não há análise antifraude automatizada ou checagem de bases reais.</p></section>
    <section className="demo-section journey-stack"><h3>Atendimento da central fictícia</h3>{!state.tickets.length && <p className="demo-empty">Os chamados de Ajuda e segurança aparecerão aqui.</p>}{state.tickets.map(t => <form className="demo-ride journey-stack" key={t.id} onSubmit={e => { e.preventDefault(); send({ type: 'support', id: t.id, status: 'Resolvido', reply: reply[t.id] || t.reply }); }}><strong>{t.reason} · {t.role === 'passenger' ? 'Passageiro' : 'Motorista'} · {t.status}</strong><p>{t.text}</p><label className="auth-field"><span>Resposta da equipe fictícia · protocolo {t.id.slice(0, 8)}</span><textarea rows={3} required maxLength={500} value={reply[t.id] ?? t.reply} onChange={e => setReply({ ...reply, [t.id]: e.target.value })}/></label><div className="demo-actions"><button className="auth-secondary" type="button" onClick={() => send({ type: 'support', id: t.id, status: 'Em atendimento', reply: reply[t.id] || t.reply || 'A equipe fictícia assumiu seu caso e está verificando os detalhes.' })}>Assumir atendimento fictício</button><button className="primary" type="submit">Responder e resolver</button></div></form>)}</section>
    <section className="demo-section journey-stack"><h3>Trilha de auditoria</h3><p>Últimos 100 eventos deste cenário. O histórico de cada viagem permanece no respectivo registro.</p><ol className="journey-audit">{state.audit.map((v, i) => <li key={i}><time>{when(v.at)}</time> {v.text}</li>)}</ol></section>
  </div>;
}
