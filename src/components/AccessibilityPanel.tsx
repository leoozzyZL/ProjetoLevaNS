import { useEffect, useState } from "react";
import { useModal } from "../hooks/useModal";

type Preferences = { size: number; contrast: boolean; motion: boolean };
const defaults: Preferences = { size: 100, contrast: false, motion: false };
const sizes = [100, 125, 150, 200];
const storageKey = "levanos-accessibility-v1";
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) || "null");
    return { size: sizes.includes(value?.size) ? value.size : 100, contrast: value?.contrast === true, motion: value?.motion === true };
  } catch { return defaults; }
}

export default function AccessibilityPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [preferences, setPreferences] = useState(readPreferences);
  const [storageError, setStorageError] = useState(false);
  const dialog = useModal(open, onClose, "accessibility");
  useEffect(() => {
    document.documentElement.style.fontSize = `${preferences.size}%`;
    document.documentElement.dataset.textSize = String(preferences.size);
    document.documentElement.dataset.contrast = String(preferences.contrast);
    document.documentElement.dataset.reducedMotion = String(preferences.motion);
    try { localStorage.setItem(storageKey, JSON.stringify(preferences)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [preferences]);
  if (!open) return null;
  return <dialog ref={dialog} className="auth-backdrop accessibility-backdrop" aria-labelledby="accessibility-title" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="auth-dialog accessibility-panel">
      <button type="button" className="auth-close" onClick={onClose} aria-label="Fechar acessibilidade">×</button>
      <h2 id="accessibility-title">Acessibilidade</h2>
      <p>Adapte a leitura e a navegação. As preferências são aplicadas em todo o site.</p>
      <fieldset><legend>Tamanho do texto</legend><div className="accessibility-sizes">{sizes.map(size => <button key={size} type="button" aria-pressed={preferences.size === size} onClick={() => setPreferences(p => ({ ...p, size }))}>{size === 100 ? "Padrão (100%)" : `${size}%`}</button>)}</div></fieldset>
      <label className="accessibility-option"><input type="checkbox" checked={preferences.contrast} onChange={event => setPreferences(p => ({ ...p, contrast: event.target.checked }))}/><span>Alto contraste</span></label>
      <label className="accessibility-option"><input type="checkbox" checked={preferences.motion} onChange={event => setPreferences(p => ({ ...p, motion: event.target.checked }))}/><span>Reduzir movimentos</span></label>
      <p className="accessibility-help">Use Tab para navegar, Enter para acionar botões e Esc para fechar janelas. O site também respeita a redução de movimentos do seu dispositivo.</p>
      <p role="status">Texto: {preferences.size}%. Alto contraste {preferences.contrast ? "ativado" : "desativado"}. Redução de movimentos {preferences.motion ? "ativada" : "conforme o dispositivo"}.</p>
      {storageError && <p role="alert">As opções funcionam nesta página, mas o navegador não permitiu salvá-las.</p>}
      <button type="button" className="auth-secondary full" onClick={() => setPreferences({ ...defaults })}>Restaurar configurações padrão</button>
      <button type="button" className="primary full" onClick={onClose}>Concluir</button>
    </div>
  </dialog>;
}
