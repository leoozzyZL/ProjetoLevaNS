type SearchableBenefit={title:string;business:string;category:string;benefit:string};
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
export function filterBenefits<T extends SearchableBenefit>(offers:T[],query:string,category:string):T[]{
 const terms=normalize(query).split(/\s+/).filter(Boolean);
 return offers.filter(offer=>{
  if(category!=='all'&&offer.category!==category)return false;
  const text=normalize([offer.title,offer.business,offer.category,offer.benefit].join(' '));
  return terms.every(term=>text.includes(term));
 });
}
