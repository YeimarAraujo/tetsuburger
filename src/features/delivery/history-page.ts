export function historyFilters(params:URLSearchParams){
  const page=Number(params.get("page")??0);
  const day=params.get("day")||null;
  const search=(params.get("q")??"").trim().toLowerCase();
  const state=params.get("state")??"all";
  if(!Number.isInteger(page)||page<0||page>100000||search.length>90||!["all","pending","done"].includes(state))return null;
  if(day&&(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day))return null;
  return {page,day,search,state};
}
export function bogotaDate(date:Date){
 return new Date(date.getTime()-18000000).toISOString().slice(0,10);
}
export function legacyPage<T extends {order_number:number;rate:number;neighborhood?:string|null;delivered_at?:string|null;pending_cash?:boolean}>(jobs:T[],filter:NonNullable<ReturnType<typeof historyFilters>>){
 const daily:Record<string,number>={};
 const filtered=jobs.filter(j=>{
  const date=j.delivered_at?bogotaDate(new Date(j.delivered_at)):"";
  if((filter.day&&date!==filter.day)||(filter.state!=="all"&&!!j.pending_cash!==(filter.state==="pending"))||
     !("#"+j.order_number+" "+(j.neighborhood??"")).toLowerCase().includes(filter.search))return false;
  if(date)daily[date]=(daily[date]??0)+j.rate;
  return true;
 });
 const start=filter.page*10;
 return {rows:filtered.slice(start,start+10),count:filtered.length,total:filtered.reduce((sum,j)=>sum+j.rate,0),daily,limited:jobs.length>=50};
}
