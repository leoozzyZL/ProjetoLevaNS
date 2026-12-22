import {useCallback,useEffect,useRef,useState} from 'react';
import {commandConnectedDemo,connectedError,joinConnectedDemo,readExtras,type Extras} from '../lib/connectedDemo';
const empty:Extras={benefits:[],coupons:[],tickets:[],ratings:[],favorites:[]};
export function useConnectedExtras(){
 const [data,setData]=useState(empty),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const mounted=useRef(true),working=useRef(false),seq=useRef(0);
 const refresh=useCallback(async()=>{const n=++seq.current;try{const next=await readExtras();if(mounted.current&&n===seq.current){setData(next);setError('');}return true;}catch(e){if(mounted.current&&n===seq.current)setError(connectedError(e));return false;}},[]);
 useEffect(()=>{mounted.current=true;void joinConnectedDemo().then(refresh).catch(e=>{if(mounted.current)setError(connectedError(e));}).finally(()=>{if(mounted.current)setLoading(false);});const timer=setInterval(()=>void refresh(),10000);const resume=()=>void refresh();window.addEventListener('online',resume);window.addEventListener('focus',resume);return()=>{mounted.current=false;seq.current++;clearInterval(timer);window.removeEventListener('online',resume);window.removeEventListener('focus',resume);};},[refresh]);
 async function act(action:string,id:string|null,data:Record<string,unknown>,notify:(s:string,error?:boolean)=>void,text:string){
  if(working.current)return false;if(!navigator.onLine){notify('Sem internet. Reconecte e tente novamente.',true);return false;}
  working.current=true;setBusy(true);
  try{await commandConnectedDemo(action,id,data);const updated=await refresh();if(mounted.current)notify(updated?text:'Ação salva. A atualização da tela está pendente; use Atualizar.',!updated);return true;}catch(e){if(mounted.current)notify(connectedError(e),true);await refresh();return false;}finally{working.current=false;if(mounted.current)setBusy(false);}
 }
 return {data,loading,busy,error,refresh,act};
}
