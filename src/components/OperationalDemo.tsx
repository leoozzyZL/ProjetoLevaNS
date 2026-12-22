import { Suspense, lazy } from "react";
import "./OperationalDemo.css";
import "./ConnectedJourney.css";
import { demoRoleForAccount } from "./demoScenario";
const ConnectedJourney = lazy(() => import('./ConnectedJourney'));

const ConnectedPartner = lazy(() => import('./ConnectedBenefits'));

export default function OperationalDemo({ scope, initialRole, onBack }: { scope: string; initialRole: string; onBack: () => void }) {
  const tab = demoRoleForAccount(initialRole);
  return <div className="demo-panel">
    <header className="demo-heading">
      <button className="auth-text-button" type="button" onClick={onBack}>← Voltar à conta</button><span className="demo-role-mobile">{initialRole}</span>
      <div className="demo-heading-title"><h2 id="auth-title">Seu painel Leva Nós</h2><p>{initialRole}</p></div>
    </header>
    <div className="demo-toolbar"><details className="demo-notice"><summary>Demonstração acadêmica <span>Sem cobrança real</span></summary><p>Dados, pedidos e valores fictícios. Sua conta acessa somente as funções do perfil cadastrado. Viagens, mensagens, ofertas, cupons e protocolos fictícios são salvos na conta. Preferências de aparência ficam neste navegador. Não há cobrança, GPS ao vivo, validação real de documentos ou acionamento de emergência.</p></details></div>
    {tab === null ? <section className="demo-section"><h3>Seu espaço institucional</h3><p>O cadastro de universidade acompanha o projeto e os interesses da instituição. Simulações de viagens, operação de motoristas e gestão de negócios pertencem aos respectivos perfis.</p><button className="auth-secondary" type="button" onClick={onBack}>Ver meus dados institucionais</button></section> : tab !== "partner" ? <><Suspense fallback={<p role="status">Carregando a demonstração…</p>}><ConnectedJourney key={`${scope}:${tab}`} scope={scope} role={tab === "driver" ? "driver" : "passenger"}/></Suspense></> : <Suspense fallback={<p role="status">Carregando ofertas…</p>}><ConnectedPartner key={scope} scope={scope}/></Suspense>}
  </div>;
}
