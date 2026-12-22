import {sessionError} from './formValidation';
import { supabase } from './supabase';
export type ConnectedProfile = {id:string;role:'passenger'|'driver'|'partner'|'institution';name:string;verified:boolean;documents:string;selfie:boolean;online:boolean;destination:string};
export type ConnectedRide = {id:string;passenger_id?:string;driver_id:string|null;cancelled_by?:string|null;cancel_reason?:string|null;origin:string;destination:string;zone:string;km:number;minutes:number;category:string;payment:string;cash:number;fare:number;fee:number;commission:number;total:number;net:number;status:string;pickup:number;progress:number;created_at:string;passenger_name:string;driver_name?:string;pin?:string|null};
export type ConnectedState = {profile:ConnectedProfile;finance:{count:number;net:number;cash:number;withdrawn:number};rides:ConnectedRide[];offers:ConnectedRide[];messages:{id:string;ride_id:string;sender_id:string;body:string;created_at:string}[];withdrawals:{id:string;driver_id:string;amount:number;created_at:string}[]};
function client() { if(!supabase) throw new Error('A conexão com as contas não está configurada.'); return supabase; }
export async function joinConnectedDemo() {const {error}=await client().rpc('leva_join'); if(error) throw error;}
export async function readConnectedDemo():Promise<ConnectedState> {const {data,error}=await client().rpc('leva_snapshot'); if(error) throw error; return data as ConnectedState;}
// Retain the same request token after an uncertain network result. The server
// returns the committed result on retry instead of creating another mutation.
const pendingRequests=new Map<string,string>();
export async function commandConnectedDemo(action:string,ride:string|null=null,data:Record<string,unknown>={}) {
 const db=client();const {data:auth}=await db.auth.getSession();
 const key=JSON.stringify([auth.session?.user.id,action,ride,data]);
 const token=action==='ping'?undefined:pendingRequests.get(key)??crypto.randomUUID();if(token)pendingRequests.set(key,token);
 const {data:result,error}=await db.rpc('leva_command',{p_action:action,p_id:ride,p_data:{...data,request_id:token}});
 if(error){if(error.code&&error.code!=='')pendingRequests.delete(key);throw error;}
 pendingRequests.delete(key);
 if(action==='start' && !result) throw {code:'P0001',message:'PIN incorreto. Confira com o passageiro no embarque. Após 5 erros, aguarde 5 minutos.'};
 return result as string|null;
}
export function confirmConnectedCommand(user:string,action:string,ride:string|null,data:Record<string,unknown>){pendingRequests.delete(JSON.stringify([user,action,ride,data]));}
export type Benefit={id:string;partner_id:string;business:string;title:string;category:string;benefit:string;conditions:string;audience:'all'|'driver'|'passenger';discount:number;expires:string;active:boolean};
export type Coupon={id:string;offer_id:string;owner_id:string;partner_id:string;code:string;title:string;business:string;conditions:string;discount:number;expires:string;used_at:string|null;amount:number|null;saving:number|null};
export type Ticket={id:string;subject:string;description:string;ride_id:string|null;created_at:string;resolved:boolean};
export type Rating={ride_id:string;author_id:string;stars:number;comment:string};
export type Extras={benefits:Benefit[];coupons:Coupon[];tickets:Ticket[];ratings:Rating[];favorites:string[]};
export async function readExtras():Promise<Extras>{const {data,error}=await client().rpc('leva_extras_snapshot');if(error)throw error;return data as Extras;}
export async function readTripMessages(id:string):Promise<ConnectedState['messages']>{const {data,error}=await client().rpc('leva_trip_messages',{p_ride:id});if(error)throw error;return data;}

export function watchConnectedDemo(refresh:()=>void,connection:(live:boolean)=>void) {
 const db=client();const channel=db.channel(`leva-connected-${crypto.randomUUID()}`);
 for(const table of ['leva_profiles','leva_rides','leva_offers','leva_messages','leva_withdrawals']) channel.on('postgres_changes',{event:'*',schema:'public',table},refresh);
 channel.subscribe(status=>connection(status==='SUBSCRIBED'));
 return ()=>{void db.removeChannel(channel);};
}
export function connectedError(error:unknown) {
 const expired=sessionError(error);if(expired)return expired;
 const e=error as {code?:string;message?:string};
 if(['PGRST202','42P01','42883'].includes(e?.code||'')) return 'A conexão entre contas ainda precisa ser ativada no Supabase. Tente novamente após a configuração.';
 if(e?.code==='23514'||e?.code==='23502') return 'Algum campo obrigatório está vazio ou fora do limite permitido. Revise os dados e tente novamente.';
 if(e?.code==='42501') return 'Sua conta não tem permissão para esta ação. Abra o painel do seu perfil ou entre novamente.';
 if(e?.code==='23505') return 'Já existe uma viagem em aberto ou outro motorista acabou de aceitar. Atualize o painel.';
 if(e?.code==='P0001') return e.message||'Não foi possível concluir esta etapa.';
 return 'Não foi possível comunicar com o servidor. Verifique a conexão e tente atualizar o painel.';
}
