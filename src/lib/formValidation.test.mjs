import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import ts from 'typescript';
const compiled=ts.transpileModule(await readFile(new URL('./formValidation.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {offerValidation,couponValidation,normalizeCoupon,sessionError,authLimitMessage}=await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const valid={business:'Negócio',title:'Oferta',benefit:'Revisão',conditions:'Agendamento',discount:10,expires:'2026-12-31'};
test('offer cannot submit blank-only fields, expired dates or invalid discounts',()=>{
 for(const key of ['business','title','benefit','conditions'])assert.match(offerValidation({...valid,[key]:'   '},'2026-12-08'),/Preencha/);
 for(const discount of [0,101,NaN,Infinity])assert.match(offerValidation({...valid,discount},'2026-12-08'),/desconto/);
 assert.match(offerValidation({...valid,expires:'2026-12-07'},'2026-12-08'),/validade/);
 assert.equal(offerValidation(valid,'2026-12-08'),'');
});
test('coupon paste accepts whitespace and case but rejects incomplete codes and invalid values',()=>{
 const code='a'.repeat(32);assert.equal(normalizeCoupon(' '+code+'\n'),code.toUpperCase());assert.equal(couponValidation(' '+code+'\n',100),'');
 assert.match(couponValidation('a'.repeat(31),100),/32/);assert.match(couponValidation('z'.repeat(32),100),/32/);
 for(const amount of [0,10001,NaN,Infinity])assert.match(couponValidation(code,amount),/valor/);
});
test('expired and deleted sessions have actionable guidance without classifying ordinary errors as logout',()=>{
 for(const error of [{status:401},{code:'PGRST301'},{message:'Conta excluída ou sessão inválida.'},{code:'refresh_token_not_found'}])assert.match(sessionError(error),/entre novamente/);
 assert.equal(sessionError({message:'Cupom expirado.'}),'');assert.equal(sessionError(null),'');
});
test("email quotas are distinct from request limits",()=>{
  assert.match(authLimitMessage({code:"over_email_send_rate_limit",status:429}),/compartilhado/);
  assert.match(authLimitMessage(new Error("Email rate limit exceeded")),/compartilhado/);
  assert.match(authLimitMessage({status:429}),/solicitações/);
  assert.equal(authLimitMessage(new Error("network")),"");
});
