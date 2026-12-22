import {money} from './demoScenario';

export function DriverBalance({balance}:{balance:number}) {
 return <><div className="connected-amount"><span>Disponível para repasse</span><strong>{money(Math.max(0,balance))}</strong></div>{balance<0&&<div className="journey-stack"><p><strong>Ajuste pendente: {money(-balance)}</strong></p><p>O dinheiro recebido do passageiro inclui valores da plataforma, como a taxa de serviço. Este ajuste será compensado nos próximos ganhos de pagamentos digitais. É apenas uma simulação: não há dívida ou cobrança real.</p></div>}</>;
}

export function DriverBalanceRows({balance}:{balance:number}) {
 return <><div className="demo-earning"><dt>Disponível para repasse</dt><dd>{money(Math.max(0,balance))}</dd></div>{balance<0&&<div><dt>Ajuste pendente</dt><dd>{money(-balance)}</dd></div>}</>;
}
