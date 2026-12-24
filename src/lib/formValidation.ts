/** UI feedback complements the authoritative validation in the database. */
export function offerValidation(value:{business:string;title:string;benefit:string;conditions:string;discount:number;expires:string},today:string){
 const fields:[keyof typeof value,string][]=[['business','o nome do negócio'],['title','o título da oferta'],['benefit','a descrição do benefício'],['conditions','as condições de uso']];
 for(const [key,label] of fields)if(!String(value[key]).trim())return `Preencha ${label}; espaços em branco não são suficientes.`;
 if(!Number.isFinite(value.discount)||value.discount<1||value.discount>100)return 'Informe um desconto entre 1% e 100%.';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value.expires)||value.expires<today)return 'Escolha uma validade a partir de hoje.';
 return '';
}
export function normalizeCoupon(value:string){return value.replace(/\s/g,'').toUpperCase();}
export function couponValidation(code:string,amount:number){
 if(!/^[A-F0-9]{32}$/.test(normalizeCoupon(code)))return 'O cupom tem 32 letras e números. Copie o código completo em Meus cupons.';
 if(!Number.isFinite(amount)||amount<0.01||amount>10000)return 'Informe um valor entre R$ 0,01 e R$ 10.000.';
 return '';
}
export function sessionError(error:unknown){
 const e=error as {code?:string;message?:string;status?:number}|null;
 const message=(e?.message??'').toLowerCase();
 if(e?.status===401||['PGRST301','PGRST302','PGRST303','session_not_found','refresh_token_not_found','refresh_token_already_used'].includes(e?.code??'')||/jwt expired|invalid jwt|conta excluída|sessão inválida/.test(message))return 'Sua sessão expirou ou a conta não está mais disponível. Volte à conta, saia e entre novamente para continuar.';
 return '';
}

export function authLimitMessage(error: unknown) {
  const e = error as {code?:string; message?:string; status?:number} | null;
  if (e?.code === "over_email_send_rate_limit" || /email rate limit/i.test(e?.message ?? "")) {
    return "O serviço atingiu o limite de envio de e-mails. Esse limite é compartilhado entre contas. Tente novamente mais tarde.";
  }
  if (e?.status === 429 || e?.code === "over_request_rate_limit" || /rate limit/i.test(e?.message ?? "")) {
    return "Aguarde um pouco antes de tentar novamente. O serviço limitou temporariamente as solicitações.";
  }
  return "";
}
