/** Reverse lookup is advisory. Keep the selected pin; never replace it with the nearest object's coordinates. */
export function normalizeMapAddress(result:any) {
 const a=result?.address||{},tags=result?.extratags||{};
 const street=String(a.road||a.street||tags['addr:street']||a.pedestrian||a.footway||a.path||'');
 const upper=street.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const types:[RegExp,string][]=[[/^(AVENIDA|AV\.?)\b/,'AVENIDA'],[/^(BOULEVARD|BLVD\.?)\b/,'BOULEVARD'],[/^CALZADA\b/,'CALZADA'],[/^(CARRETERA|CARR\.?)\b/,'CARRETERA'],[/^CAMINO\b/,'CAMINO'],[/^PRIVADA\b/,'PRIVADA'],[/^CALLEJON\b/,'CALLEJÓN'],[/^CALLE\b/,'CALLE']];
 return {street,street_number:String(a.house_number||a.street_number||tags['addr:housenumber']||''),postal_code:String(a.postcode||a.postal_code||tags['addr:postcode']||''),road_type:types.find(([rx])=>rx.test(upper))?.[1]||'',neighborhood:String(a.neighbourhood||a.neighborhood||a.suburb||a.quarter||tags['addr:suburb']||''),locality:String(a.city||a.town||a.village||a.hamlet||a.locality||tags['addr:city']||''),municipality:String(a.municipality||a.county||a.city_district||a.city||a.town||''),state:String(a.state||a.region||tags['addr:state']||''),place_name:['boundary','place','highway'].includes(result?.category)?'':String(result?.namedetails?.name||result?.name||''),display_name:String(result?.display_name||'')};
}
const cache=new Map<string,{at:number,value:ReturnType<typeof normalizeMapAddress>}>();
const requests=new Map<string,Promise<ReturnType<typeof normalizeMapAddress>>>();
let queue:Promise<unknown>=Promise.resolve(),lastRequest=0;
export async function reverseMapAddress(latitude:number,longitude:number) {
 const key=latitude.toFixed(6)+','+longitude.toFixed(6),cached=cache.get(key);
 if(cached&&Date.now()-cached.at<86400000)return cached.value;
 const current=requests.get(key);if(current)return current;
 const request=queue.then(async()=>{
  const wait=1100-(Date.now()-lastRequest);if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));lastRequest=Date.now();
  const params=new URLSearchParams({format:'jsonv2',lat:String(latitude),lon:String(longitude),zoom:'18',layer:'address',addressdetails:'1',namedetails:'1',extratags:'1','accept-language':'es'});
  const response=await fetch('https://nominatim.openstreetmap.org/reverse?'+params,{headers:{'User-Agent':'NEXORA/1.0 (https://cooatii.com/)','Accept':'application/json'},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('El servicio de domicilio no está disponible');
  const raw:any=await response.json();if(raw.error)throw Error('No se encontró el domicilio del punto');
  const value=normalizeMapAddress(raw);if(cache.size>=256)cache.delete(cache.keys().next().value!);cache.set(key,{at:Date.now(),value});return value;
 });queue=request.then(()=>undefined,()=>undefined);requests.set(key,request);
 try{return await request;}finally{requests.delete(key);}
}
export function mapsPlaceName(value:string) {
 const name=decodeURIComponent(value).replace(/\+/g,' ').trim();
 return /^@?-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?(?:,.*)?$/.test(name)?'':name;
}
