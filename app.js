"use strict";
const CFG=window.INVENTARIO_CONFIG||{};
const BASE=CFG.apiBase||'/api/paginas.asmx/';
const $=id=>document.getElementById(id);
let currentUser='', selected=null, busy=false, editingRecordId=null;
const FIELD_GROUPS={
 ident:[['CodigoNuevo','Código nuevo',true],['CodSbn','Código patrimonial'],['Cod2023','Código 2023'],['Cod2025','Código 2025'],['Serie','Serie'],['DescripcionActivo','Descripción del activo',true],['Marca','Marca'],['Modelo','Modelo'],['Material','Material'],['Observacion1','Observación 1'],['Observacion2','Observación 2'],['Color','Color'],['Largo','Largo'],['Ancho','Ancho'],['Alto','Alto']],
 ubic:[['UbicacionCodigo','Código de ubicación'],['UbicacionDescripcion','Descripción de ubicación'],['CoordinacionArea','Coordinación / área'],['SubunidadServicio','Subunidad / servicio'],['UnidadOrganica','Unidad orgánica'],['UsuarioAsignadoNombre','Usuario asignado'],['Locador','Locador']]
};
const FIELDS=[...FIELD_GROUPS.ident,...FIELD_GROUPS.ubic];
const PICKER_FIELDS=['UbicacionCodigo','UsuarioAsignadoNombre','Locador'];
const pickers={UbicacionCodigo:{store:'ubicaciones',keys:['Codigo','Descripcion'],caption:'Ubicación'},UsuarioAsignadoNombre:{store:'usuarios',keys:['CodigoUsuario','NombreCompleto'],caption:'Usuario asignado'},Locador:{store:'locadores',keys:['CodigoLocador','NombreCompleto'],caption:'Locador'}};
$('fields').innerHTML=Object.entries(FIELD_GROUPS).map(([group,items])=>`<div class="field-group" data-group="${group}">${items.map(([key,label])=>`<label>${label}<input name="${key}" autocomplete="off">${['Marca','Modelo','Serie'].includes(key)?`<span class="missing-field-actions"><button type="button" data-missing="${key}" data-value="${key==='Modelo'?'S/M':key==='Marca'?'S/M':'S/S'}">${key==='Modelo'?'S/M':key==='Marca'?'S/M':'S/S'}</button><button type="button" data-missing="${key}" data-value="Inaccesible">Inaccesible</button><button type="button" data-missing="${key}" data-value="Ilegible">Ilegible</button></span>`:''}</label>`).join('')}</div>`).join('');
// Optional dimensions: preserve typed values until the user saves or starts another asset.
const dimensionKeys=['Largo','Ancho','Alto'];
const dimensionForm=$('form');
const dimensionToggle=document.createElement('input');
dimensionToggle.type='checkbox';dimensionToggle.id='sinDimensiones';dimensionToggle.style.width='auto';
const dimensionLabel=document.createElement('label');
dimensionLabel.style.display='flex';dimensionLabel.style.alignItems='center';dimensionLabel.style.gap='8px';
dimensionLabel.append(dimensionToggle,document.createTextNode('Sin dimensiones'));
const dimensionHeading=document.createElement('strong');dimensionHeading.textContent='Dimensiones';
const dimensionStart=dimensionForm.elements.namedItem('Largo').closest('label');
dimensionStart.before(dimensionHeading,dimensionLabel);
function applyDimensionToggle(){
 for(const key of dimensionKeys)dimensionForm.elements.namedItem(key).disabled=dimensionToggle.checked;
}
function resetDimensionToggle(){dimensionToggle.checked=false;applyDimensionToggle()}
dimensionToggle.addEventListener('change',applyDimensionToggle);
dimensionForm.addEventListener('reset',resetDimensionToggle);
// Shortcuts used by Android inventory operators; never overwrite without an explicit tap.
$('fields').addEventListener('click',event=>{
 const button=event.target.closest('button[data-missing]');if(!button)return;
 const field=$('form').elements.namedItem(button.dataset.missing);if(!field)return;
 field.value=button.dataset.value;field.dispatchEvent(new Event('input',{bubbles:true}));
 field.focus();
});
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('inventariofw-pwa',4);r.onupgradeneeded=()=>{for(const name of ['masters','records','session','meta','imageCorrections'])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:'id'})};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function transact(store,mode,fn){const db=await openDB();return new Promise((ok,no)=>{const tx=db.transaction(store,mode),req=fn(tx.objectStore(store));let result; if(req){req.onsuccess=()=>{result=req.result};req.onerror=()=>no(req.error)}tx.oncomplete=()=>{db.close();ok(result)};tx.onerror=()=>{db.close();no(tx.error)}})}
const put=(store,item)=>transact(store,'readwrite',s=>s.put(item));
const get=(store,id)=>transact(store,'readonly',s=>s.get(id));
const all=store=>transact(store,'readonly',s=>s.getAll());
async function request(url,init){let r;try{r=await fetch(url,init)}catch(e){throw Error('No se pudo conectar. Revise internet, HTTPS y el proxy/CORS: '+e.message)}if(!r.ok){const errorText=await r.text().catch(()=> '');throw Error('HTTP '+r.status+': '+errorText.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,200))}const txt=await r.text();let j;try{j=JSON.parse(txt)}catch{throw Error('Respuesta no JSON ('+(r.headers.get('content-type')||'sin tipo')+'): '+txt.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').slice(0,180))};let d=j?.d??j;if(typeof d==='string'){try{d=JSON.parse(d)}catch{}}return d}
function api(method,data){return request(BASE+method,{method:'POST',headers:{'Content-Type':'application/json; charset=utf-8','Accept':'application/json'},body:JSON.stringify(data)})}
// ASMX devuelve JSON para maestros pero puede devolver XML al recibir formularios.
function diagnosticError(message,meta={},confirmedRejection=false){
 const e=new Error(message);e.confirmedRejection=confirmedRejection;e.diagnostic=meta;return e;
}
async function postToma(body){
 const started=performance.now(),requestId='pwa-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,9);
 const details={requestId,phase:'Conectando con Vercel',httpStatus:'Sin respuesta',elapsedMs:0,upstreamStatus:'No disponible',upstreamMs:'No disponible',origin:'PWA'};
 const finish=()=>{details.elapsedMs=Math.round(performance.now()-started);return details};
 let resp;
 try{resp=await fetch(BASE+'InsUpdtTomaActivoIsnV2',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Accept':'*/*','X-Inventory-Request-Id':requestId},body,cache:'no-store'})}
 catch(e){throw diagnosticError('SIN CONFIRMACIÓN: conexión interrumpida antes de recibir HTTP ('+e.message+'). No se puede saber si SQL guardó la toma.',finish())}
 details.httpStatus=resp.status;details.origin=resp.headers.get('X-Inventory-Proxy')||'Respuesta recibida';details.upstreamStatus=resp.headers.get('X-Inventory-Upstream-Status')||'No disponible';details.upstreamMs=resp.headers.get('X-Inventory-Upstream-Ms')||'No disponible';details.phase='Leyendo respuesta HTTP';
 let raw;
 try{raw=await resp.text()}catch(e){throw diagnosticError('SIN CONFIRMACIÓN: HTTP '+resp.status+' recibido, pero no se pudo leer la respuesta ('+e.message+').',finish())}
 let value=raw.trim();
 if(/^\s*</.test(value)){
  const xml=new DOMParser().parseFromString(value,'text/xml');
  if(xml.querySelector('parsererror'))throw diagnosticError('SIN CONFIRMACIÓN: XML inválido',finish());
  value=xml.documentElement?.textContent?.trim()||'';
 }
 for(let i=0;i<3;i++){try{const parsed=JSON.parse(value);if(typeof parsed==='string')value=parsed.trim();else if(parsed&&typeof parsed==='object'&&'d' in parsed)value=typeof parsed.d==='string'?parsed.d.trim():JSON.stringify(parsed.d);else if(parsed&&typeof parsed==='object')value=String(parsed.message??parsed.Message??parsed.result??parsed.Result??JSON.stringify(parsed));else value=String(parsed)}catch{break}}
 const message=value.replace(/\s+/g,' ').trim();
 details.phase='Validando respuesta del servidor';
 if(!resp.ok){
  const rejection=resp.status>=400&&resp.status<500&&!!message&&!/timeout|gateway|connection|conectar|proxy/i.test(message);
  throw diagnosticError('HTTP '+resp.status+': '+(message||'Sin detalle').slice(0,700),finish(),rejection);
 }
 if(!/^OK(?:\b|\s|:|$)/i.test(message)){
  const rejection=!!message&&/^(ERROR|FALSE|FALLO|RECHAZADO|EXCEPTION)\b/i.test(message);
  throw diagnosticError('HTTP '+resp.status+': '+(message||'Respuesta vacía, sin OK').slice(0,700),finish(),rejection);
 }
 details.phase='Confirmación OK';return {message,diagnostic:finish()};
}

function rowsOf(d){if(Array.isArray(d))return d;for(const key of ['Table','data','rows','Rows'])if(Array.isArray(d?.[key]))return d[key];throw Error('Formato de maestro no reconocido')}
function show(view){document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==view);$('login').hidden=true;$('app').hidden=false;if(view==='home')renderRecords();if(view==='sync')refreshSyncReport();if(view==='record')setTab('ident')}
function setTab(tab){document.querySelectorAll('[data-group]').forEach(el=>el.hidden=el.dataset.group!==tab);document.querySelectorAll('[data-tab]').forEach(el=>el.classList.toggle('active',el.dataset.tab===tab));document.querySelectorAll('[data-photo-group]').forEach(el=>el.hidden=tab!=='fotos');document.querySelectorAll('[data-state-group]').forEach(el=>el.hidden=tab!=='ident')}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
function online(){$('connection').textContent=navigator.onLine?'● Conectado':'● Sin conexión'}addEventListener('online',online);addEventListener('offline',online);online();
const contextFields=FIELD_GROUPS.ubic.map(([key])=>key);
const contextKey=()=> 'last-toma-context:'+currentUser.trim().toUpperCase();
const requiredFields=['CodigoNuevo','DescripcionActivo','UbicacionCodigo','UsuarioAsignadoNombre','Marca','Modelo','Serie'];
let editPhotos=[];
const progress=document.createElement('p');progress.setAttribute('aria-live','polite');$('recordMode').after(progress);
function updateTomaProgress(){
 const f=$('form').elements;
 const count=requiredFields.filter(k=>String(f.namedItem(k).value||'').trim()).length+['photo','qr'].filter((k,i)=>$(k).files.length||editPhotos[i]).length;
 progress.textContent='Toma: '+Math.round(count/9*100)+'% ('+count+'/9 requisitos obligatorios)';
 for(const k of requiredFields){const el=f.namedItem(k);el.style.borderColor=el.value.trim()?'#23834b':'#d97706';}
}
$('form').addEventListener('input',updateTomaProgress);$('form').addEventListener('change',updateTomaProgress);$('form').addEventListener('click',()=>queueMicrotask(updateTomaProgress));
for(const k of requiredFields){const el=$('form').elements.namedItem(k);el.setAttribute('aria-required','true');el.closest('label').prepend(' * ');}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=async()=>{if(b.dataset.view==='record'&&!editingRecordId){$('form').reset();editPhotos=[];$('recordMode').textContent='Nueva toma';try{const saved=await get('meta',contextKey());for(const k of contextFields)$('form').elements.namedItem(k).value=saved?.data?.[k]??''}catch(e){console.warn('Contexto no disponible',e)}}show(b.dataset.view);if(b.dataset.view==='record')updateTomaProgress()});
$('logout').onclick=()=>{currentUser='';$('app').hidden=true;$('login').hidden=false;$('pass').value=''};
function toHex(bytes){return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function passwordKey(pw,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pw),'PBKDF2',false,['deriveBits']);return toHex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new Uint8Array(salt),iterations:210000,hash:'SHA-256'},key,256))}
$('enter').onclick=async()=>{const u=$('user').value.trim(),pw=$('pass').value;if(!u||!pw)return alert('Ingrese usuario y contraseña');$('enter').disabled=true;try{let ok=false; if(navigator.onLine){const result=await api('ValidarUsuarioSistema',{usuario:u,clave:pw});if(!result?.Autenticado)throw Error('Usuario o contraseña incorrectos o inactivo');const salt=Array.from(crypto.getRandomValues(new Uint8Array(16)));await put('session',{id:'login',user:u,salt,hash:await passwordKey(pw,salt),validatedAt:Date.now()});ok=true}else{const saved=await get('session','login');if(saved?.user!==u||!saved.hash||!saved.salt)throw Error('Primero debe ingresar con internet en este dispositivo');if(await passwordKey(pw,saved.salt)!==saved.hash)throw Error('Contraseña incorrecta');ok=true}if(ok){currentUser=u;$('pass').value='';show('home')}}catch(e){alert('No se pudo iniciar sesión: '+e.message)}finally{$('enter').disabled=false}};
// Scan only the chosen search field. ZXing uses its callback-based camera API on iOS Safari.
let scanStream=null,scanFrame=0,scanActive=false,scanReader=null,scanGeneration=0;
function closeScanner(){
 scanGeneration++;scanActive=false;
 if(scanFrame)cancelAnimationFrame(scanFrame);scanFrame=0;
 if(scanReader){try{scanReader.reset()}catch(e){}scanReader=null}
 if(scanStream){scanStream.getTracks().forEach(t=>t.stop());scanStream=null}
 const video=$('scanVideo');try{video.pause()}catch(e){}
 if(video.srcObject){try{video.srcObject.getTracks().forEach(t=>t.stop())}catch(e){}}
 video.srcObject=null;$('scanOverlay').hidden=true;
}
function acceptScan(value,target,button){
 if(!value||!scanActive)return;
 closeScanner();
 for(const id of ['search2023','search2025','searchPatrimonial','searchSerie'])$(id).value='';
 $(target).value=String(value).trim();
 $('found').textContent='Código escaneado. Pulsa Buscar activo.';
 $(target).focus();
}
$('scanClose').onclick=closeScanner;
document.addEventListener('visibilitychange',()=>{if(document.hidden)closeScanner()});
document.querySelectorAll('[data-scan]').forEach(button=>button.onclick=async()=>{
 const target=button.dataset.scan;
 if(!navigator.mediaDevices?.getUserMedia){alert('La cámara no está disponible en este navegador.');return}
 if(!('BarcodeDetector' in window)&&!window.ZXing){alert('El lector no se cargó. Conéctate a internet y vuelve a abrir InventarioFW.');return}
 closeScanner();const generation=scanGeneration;
 $('scanOverlay').hidden=false;$('scanStatus').textContent='Abriendo cámara...';
 try{
  const video=$('scanVideo');
  if(!('BarcodeDetector' in window)){
   // ZXing owns the camera stream and reports decoded values through a callback.
   const reader=new ZXing.BrowserMultiFormatReader();
   scanReader=reader;scanActive=true;
   $('scanStatus').textContent='Apunta la cámara al código. Esperando imagen...';
   await reader.decodeFromVideoDevice(undefined,video,(result,error)=>{
    if(generation!==scanGeneration||!scanActive)return;
    if(result){acceptScan(result.getText(),target,button);return}
    if(error&&!(error instanceof ZXing.NotFoundException))$('scanStatus').textContent='Enfoca el QR o código de barras.';
   });
   if(generation!==scanGeneration){reader.reset();return}
   $('scanStatus').textContent='Enfoca el QR o código de barras.';
  }else{
   const formats=await BarcodeDetector.getSupportedFormats();
   const preferred=['qr_code','code_128','code_39','ean_13','ean_8','itf','codabar','upc_a','upc_e','data_matrix','pdf417'].filter(f=>formats.includes(f));
   if(!preferred.length)throw Error('No hay formatos de código compatibles.');
   const detector=new BarcodeDetector({formats:preferred});
   const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
   if(generation!==scanGeneration){stream.getTracks().forEach(t=>t.stop());return}
   scanStream=stream;video.srcObject=stream;await video.play();
   if(generation!==scanGeneration)return;
   scanActive=true;$('scanStatus').textContent='Enfoca el QR o código de barras.';
   let scanning=false;
   const tick=async()=>{
    if(!scanActive||generation!==scanGeneration)return;
    if(!scanning&&video.readyState>=2){
     scanning=true;
     try{const codes=await detector.detect(video);if(codes.length&&codes[0].rawValue){acceptScan(codes[0].rawValue,target,button);return}}
     catch(e){$('scanStatus').textContent='No se pudo leer: '+e.message}
     finally{scanning=false}
    }
    if(scanActive&&generation===scanGeneration)scanFrame=requestAnimationFrame(tick);
   };
   scanFrame=requestAnimationFrame(tick);
  }
 }catch(e){
  if(generation!==scanGeneration)return;
  closeScanner();alert('No se pudo abrir el escáner: '+e.message);
 }
});
const SEARCH_FIELDS={Cod2023:['Cod2023','Codigo2023'],Cod2025:['Cod2025','Codigo2025','Codigo2020','Cod2020'],CodSbn:['CodSbn','CodigoPatrimonial','CodigoSBN'],Serie:['Serie','NumeroSerie','NroSerie','SerieActivo','NumSerie']};
$('clearSearch').onclick=()=>{for(const id of ['search2023','search2025','searchPatrimonial','searchSerie'])$(id).value='';$('found').textContent=''};
// Optional offline reference for the 5,092 patrimonial assets, keyed independently by each identifier.
let specialAssetsPromise;
async function specialAssets(){
 if(!specialAssetsPromise)specialAssetsPromise=fetch('./activos_especiales_detalle.tsv').then(r=>r.ok?r.text():'').then(t=>{
  const maps={CodSbn:new Map(),Cod2025:new Map(),Cod2023:new Map(),Serie:new Map()};
  for(const line of t.split(/\r?\n/)){const [pat,c25,c23,serie,marca,modelo]=line.split('\t');if(!pat)continue;const item={pat,c25,c23,serie,marca,modelo};
   for(const [field,key] of [['CodSbn',pat],['Cod2025',c25],['Cod2023',c23],['Serie',serie]])if(key)maps[field].set(key.trim().toLocaleLowerCase(),item);
  }return maps;
 }).catch(()=>({CodSbn:new Map(),Cod2025:new Map(),Cod2023:new Map(),Serie:new Map()}));
 return specialAssetsPromise;
}
$('lookup').onclick=async()=>{
 const criteria=[['Cod2023',$('search2023').value.trim()],['Cod2025',$('search2025').value.trim()],['CodSbn',$('searchPatrimonial').value.trim()],['Serie',$('searchSerie').value.trim()]].filter(([,v])=>v);
 if(criteria.length!==1){$('found').textContent='Ingresa solo uno de los cuatro criterios de búsqueda.';return}
 const [field,value]=criteria[0],q=value.toLocaleLowerCase();
 const master=await get('masters','activos');const rows=master?.rows||[];
 selected=rows.find(x=>SEARCH_FIELDS[field].some(k=>String(x[k]??'').trim().toLocaleLowerCase()===q));
 $('found').textContent=selected?'Activo encontrado en maestros locales':'No se encontró el activo en los maestros descargados';
 if(!selected)return;
 const special=(await specialAssets())[field].get(q) || (await specialAssets()).CodSbn.get(String(SEARCH_FIELDS.CodSbn.map(k=>selected[k]).find(Boolean)||'').trim().toLocaleLowerCase()) || (await specialAssets()).Cod2025.get(String(SEARCH_FIELDS.Cod2025.map(k=>selected[k]).find(Boolean)||'').trim().toLocaleLowerCase()) || (await specialAssets()).Cod2023.get(String(SEARCH_FIELDS.Cod2023.map(k=>selected[k]).find(Boolean)||'').trim().toLocaleLowerCase()) || (await specialAssets()).Serie.get(String(SEARCH_FIELDS.Serie.map(k=>selected[k]).find(Boolean)||'').trim().toLocaleLowerCase());
 resetDimensionToggle();
 const form=$('form').elements;
 // Igual que Android: solo datos de identificación; el código nuevo siempre queda vacío.
 form.namedItem('CodigoNuevo').value='';
 for(const [key,aliases] of Object.entries(SEARCH_FIELDS))form.namedItem(key).value=aliases.map(k=>selected[k]).find(v=>v!==null&&v!==undefined)??'';
 for(const [key,aliases] of Object.entries({
  DescripcionActivo:['DescripcionActivo','Descripcion','descripcion'],
  Color:['Color'],Largo:['Largo'],Ancho:['Ancho'],Alto:['Alto']
 }))form.namedItem(key).value=aliases.map(k=>selected[k]).find(v=>v!==null&&v!==undefined)??'';
 const estado=String(selected.EstadoActivo??selected.Estado??'').trim().toUpperCase();
 form.namedItem('EstadoActivo').value=({B:'B',BUENO:'B',R:'R',REGULAR:'R',M:'M',MALO:'M'})[estado]??'';
 // All master assets receive their available identification details; legacy TSV is fallback only.
 const firstValue=(aliases,fallback='')=>aliases.map(k=>selected[k]).find(v=>v!=null&&String(v).trim()!=='')??fallback;
 for(const [key,aliases,fallback] of [
  ['Marca',['Marca','MarcaActivo','marca'],special?.marca],
  ['Modelo',['Modelo','ModeloActivo','modelo'],special?.modelo],
  ['Serie',SEARCH_FIELDS.Serie,special?.serie],
  ['Material',['Material','MaterialActivo','material'],''],
  ['Largo',['Largo','largo','Longitud'],''],
  ['Ancho',['Ancho','ancho'],''],
  ['Alto',['Alto','alto','Altura'],'']
 ])form.namedItem(key).value=firstValue(aliases,fallback??'');
 updateTomaProgress();
 // No modificar ubicación, usuario, locador ni fotografías.
};
$('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const data=Object.fromEntries([...f.entries()].filter(([k])=>!['photo','qr','seriesphoto'].includes(k)));if(dimensionToggle.checked)for(const key of dimensionKeys)data[key]='';data.Usuario=currentUser;data.EstadoActivo=f.get('EstadoActivo');data.Sit=f.get('Sit')||'EN USO';data.EsTercero=f.has('EsTercero')?'true':'false';for(const k of ['Marca','Modelo','Serie']){if(!data[k]?.trim()){setTab('ident');$('form').elements.namedItem(k).focus();return alert(k+' obligatorio')}}if(!data.CodigoNuevo?.trim()){setTab('ident');return alert('Código nuevo obligatorio')}if(!data.DescripcionActivo?.trim()){setTab('ident');return alert('Descripción del activo obligatoria')}if(!data.UbicacionCodigo?.trim()){setTab('ubic');return alert('Seleccione una ubicación')}if(!data.UsuarioAsignadoNombre?.trim()){setTab('ubic');return alert('Seleccione un usuario asignado')}if((!$('photo').files.length&&!((editingRecordId&&await get('records',editingRecordId))?.photos?.[0]))||(!$('qr').files.length&&!((editingRecordId&&await get('records',editingRecordId))?.photos?.[1]))){setTab('fotos');return alert('Foto del activo y foto del QR son obligatorias')}data.Ubicacion=data.UbicacionCodigo;if(data.CodSbn?.length&&data.CodSbn.length!==12&&!confirm('El código patrimonial no tiene 12 caracteres. ¿Guardar igualmente?'))return;const prior=editingRecordId?await get('records',editingRecordId):null;
if(prior?.sentData)return alert('Esta toma ya se envió al servidor y no puede editarse localmente.');
const item=prior||{id:crypto.randomUUID(),remoteId:Math.floor(100000000+Math.random()*899999999),status:'pending',createdAt:new Date().toISOString(),sentData:false,uploaded:[false,false,false],attempts:0};
item.data=data;item.photos=['photo','qr','seriesphoto'].map((id,i)=>$(id).files[0]||prior?.photos?.[i]||null);try{await put('records',item);try{await put('meta',{id:contextKey(),data:Object.fromEntries(contextFields.map(k=>[k,data[k]??'']))})}catch(e){console.warn('No se guardó contexto',e)}editPhotos=[];alert('Inventario y fotografías guardados localmente');e.target.reset();editingRecordId=null;$('recordMode').textContent='Nueva toma';selected=null;$('found').textContent='';show('home')}catch(err){alert('No se pudo guardar: '+err.message)}};
async function editRecord(id){
 const r=await get('records',id);if(!r)return alert('No se encontró la toma');
 const state=await syncState(r);if(state.sentData||state.status==='synced'||state.deliveryState==='sending-unconfirmed')return alert('Esta toma ya fue enviada y no puede modificarse localmente.');
 editingRecordId=id;editPhotos=r.photos||[];$('form').reset();
 for(const [key,val] of Object.entries(r.data||{})){const el=$('form').elements.namedItem(key);if(!el)continue;if(el.type==='checkbox')el.checked=val===true||val==='true';else el.value=val??''}
 $('recordMode').textContent='Editando toma '+(r.data.CodigoNuevo||'');$('found').textContent='Las fotografías guardadas se conservan; selecciona archivos solo si deseas reemplazarlas.';
 show('record');updateTomaProgress();
}
$('cancelEdit').onclick=()=>{editingRecordId=null;$('form').reset();$('recordMode').textContent='Nueva toma';show('home')};
async function authorizeRetry(id){
 const r=await get('records',id);if(!r)return alert('No se encontró la toma');
 const st=await syncState(r);
 if(st.sentData||st.status==='synced'||st.deliveryState!=='sending-unconfirmed')return alert('La toma no requiere desbloqueo.');
 const code=r.data?.CodigoNuevo||'';
 const approved=confirm('Toma '+code+': antes de reintentar debes verificar en SQL Server que NO exista esta toma. Si ya existe, cancelar para evitar duplicados. ¿Confirmas que verificaste que NO existe en SQL?');
 if(!approved)return;
 st.deliveryState='retry-authorized';st.lastError='Reintento autorizado manualmente tras verificación SQL';await saveSyncState(st);
 await renderRecords();
 alert('Reintento habilitado solo para '+code+'. Pulsa Sincronizar inventarios pendientes. Se conservará el mismo ID de envío y las fotografías.');
}
async function renderRecords(){
 const rows=await all('records');const states=new Map();for(const r of rows)states.set(r.id,await syncState(r));const codes=new Map();
 for(const r of rows){const code=String(r.data?.CodigoNuevo??'').trim().toUpperCase();if(!code)continue;codes.set(code,Boolean(codes.get(code)||states.get(r.id).status!=='synced'))}
 const pending=[...codes.values()].filter(Boolean).length;
 $('stats').textContent=`Total: ${codes.size} · Pendientes: ${pending} · Sincronizados: ${codes.size-pending}`;
 $('records').replaceChildren();
 for(const r of rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))){
  const div=document.createElement('div');div.className='item';
  const label=document.createElement('span');label.textContent=(r.data.CodigoNuevo||r.data.CodSbn||'Sin código')+' — '+(states.get(r.id).status==='synced'?'Sincronizado':states.get(r.id).sentData?'Fotos pendientes':'Pendiente');div.append(label);
  if(!states.get(r.id).sentData&&states.get(r.id).status!=='synced'){const btn=document.createElement('button');btn.type='button';btn.textContent='Editar';btn.onclick=()=>editRecord(r.id);div.append(btn)}

  $('records').append(div)
 }
 if(!rows.length)$('records').textContent='No hay registros locales';
}
function log(s){$('log').textContent+=s+'\n'}
// Replace only the master store, atomically, after all downloads succeed.
async function replaceMasters(entries){
 const db=await openDB();
 return new Promise((resolve,reject)=>{
  let tx;
  try{
   tx=db.transaction('masters','readwrite');
   tx.oncomplete=()=>{db.close();resolve()};
   tx.onabort=()=>{db.close();reject(tx.error||Error('Actualización de maestros cancelada'))};
   const store=tx.objectStore('masters');
   store.clear();
   for(const entry of entries)store.put(entry);
  }catch(e){if(tx){try{tx.abort()}catch{}}db.close();reject(e)}
 });
}
$('syncmasters').onclick=async()=>{
 if(!navigator.onLine)return alert('Necesitas internet');
 $('syncmasters').disabled=true;$('log').textContent='';
 const endpoints=[['usuariosSistema','ObtenerMaestroUsuariosSistema'],['ubicaciones','ObtenerMaestroUbicacionesV2'],['usuarios','ObtenerMaestroUsuarios'],['locadores','ObtenerMaestroLocadores']];
 const entries=[];
 try{
  for(const [id,method] of endpoints){
   log('Descargando '+id+'...');
   const rows=rowsOf(await api(method,{}));
   if(id==='usuariosSistema'&&!rows.length)throw Error('UsuariosSistema vacío');
   entries.push({id,rows,updatedAt:new Date().toISOString()});
   log('Descargado: '+rows.length+' registros');
  }
  const size=Number(CFG.pageSize)||500;let page=1,rows=[];
  while(true){
   log('Activos, página '+page+'...');
   const batch=rowsOf(await api('ObtenerMaestroActivosV2',{pagina:page,tamanoPagina:size}));
   rows.push(...batch);log('Activos descargados: '+rows.length);
   if(batch.length<size)break;
   if(page++>10000)throw Error('Límite de páginas superado');
  }
  if(!rows.length)throw Error('Maestro de activos vacío');
  entries.push({id:'activos',rows,updatedAt:new Date().toISOString()});
  log('Reemplazando maestros anteriores...');
  await replaceMasters(entries);
  selected=null;
  log('Maestros renovados correctamente: '+rows.length+' activos. Tomas y fotografías conservadas.');
 }catch(e){log('ERROR: '+e.message+'; se conservan los maestros previos.')}
 finally{$('syncmasters').disabled=false}
};


function setupMasterSelectors(){
 for(const [field,meta] of Object.entries(pickers)){
  const input=$('form').elements.namedItem(field);
  input.placeholder='Buscar en maestro local';
  const btn=document.createElement('button');btn.type='button';btn.className='picker-button';btn.textContent='Buscar '+meta.caption.toLowerCase();input.after(btn);if(field==='Locador'){const clear=document.createElement('button');clear.type='button';clear.className='picker-clear';clear.textContent='🗑 Limpiar locador';clear.setAttribute('aria-label','Quitar locador');clear.onclick=()=>{input.value=''};btn.after(clear)}
  btn.onclick=async()=>{const rows=(await get('masters',meta.store))?.rows||[];if(!rows.length)return alert('Sin datos de '+meta.store+'. Utilice Sincronizar maestros primero.');const modal=$('masterPicker'),search=$('pickerSearch'),list=$('pickerResults');$('pickerTitle').textContent='Seleccionar '+meta.caption;modal.hidden=false;search.value=input.value||'';function paint(){const q=search.value.trim().toLocaleLowerCase();list.replaceChildren();const matches=rows.filter(o=>o.Activo!==false&&o.Activo!==0&&meta.keys.some(k=>String(o[k]??'').toLocaleLowerCase().includes(q))).slice(0,75);for(const obj of matches){const item=document.createElement('button');item.type='button';item.className='picker-result';item.textContent=meta.keys.map(k=>obj[k]||'').filter(Boolean).join(' — ');item.onclick=()=>{input.value=field==='UbicacionCodigo'?String(obj.Codigo||''):String(obj.NombreCompleto||'');if(field==='UbicacionCodigo'){const f=$('form').elements;for(const [key,value] of Object.entries({UbicacionDescripcion:obj.Descripcion,CoordinacionArea:obj.CoordinacionArea,SubunidadServicio:obj.SubunidadServicio,UnidadOrganica:obj.UnidadOrganica}))f.namedItem(key).value=value??'';}modal.hidden=true};list.append(item)}if(!matches.length)list.textContent='Sin coincidencias'}search.oninput=paint;paint();search.focus()};
 }
 $('pickerClose').onclick=()=>$('masterPicker').hidden=true;
 $('form').elements.namedItem('UbicacionCodigo').addEventListener('change',async e=>{const rows=(await get('masters','ubicaciones'))?.rows||[];const match=rows.find(r=>String(r.Codigo||'').trim()===e.target.value.trim());if(!match)return;const f=$('form').elements;for(const [key,val] of Object.entries({UbicacionDescripcion:match.Descripcion,CoordinacionArea:match.CoordinacionArea,SubunidadServicio:match.SubunidadServicio,UnidadOrganica:match.UnidadOrganica}))f.namedItem(key).value=val??''});
}
setupMasterSelectors();
function setupAssetCatalog(){
 const input=$('form').elements.namedItem('DescripcionActivo');
 if(!input)return;
 const btn=document.createElement('button');btn.type='button';btn.className='picker-button';btn.textContent='🔍 Buscar en catálogo de bienes';input.after(btn);
 const normalize=v=>String(v??'').trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
 btn.onclick=async()=>{
  try{
   const rows=(await get('masters','activos'))?.rows||[];
   const unique=new Map();
   for(const row of rows){const desc=[row.DescripcionActivo,row.Descripcion,row.descripcion].map(v=>String(v??'').trim()).find(Boolean);if(desc&&!unique.has(normalize(desc)))unique.set(normalize(desc),desc)}
   const catalog=[...unique.values()].sort((a,b)=>a.localeCompare(b,'es'));
   if(!catalog.length)return alert('Catálogo vacío. Sincronice maestros primero.');
   const modal=$('masterPicker'),search=$('pickerSearch'),list=$('pickerResults');
   $('pickerTitle').textContent='Catálogo de bienes ('+catalog.length+')';modal.hidden=false;search.value='';
   function paint(){const q=normalize(search.value);list.replaceChildren();const matches=catalog.filter(v=>normalize(v).includes(q));for(const desc of matches.slice(0,75)){const item=document.createElement('button');item.type='button';item.className='picker-result';item.textContent=desc;item.onclick=()=>{input.value=desc;input.dispatchEvent(new Event('input',{bubbles:true}));modal.hidden=true};list.append(item)}if(!matches.length)list.textContent='Sin coincidencias';else if(matches.length>75){const hint=document.createElement('p');hint.textContent='Mostrando 75 de '+matches.length+'. Escriba para filtrar.';list.append(hint)}}
   search.oninput=paint;paint();search.focus();
  }catch(e){alert('No se pudo abrir el catálogo: '+e.message)}
 };
}
setupAssetCatalog();


const SEND_FIELDS=['CodSbn','Cod2020','CodigoNuevo','Piso','Servicio','Ambiente','ObsAmbiente','DescripcionActivo','DescripcionAdicional','EstadoActivo','Sit','EsTercero','TipoActivo','TipoEquipo','AnioFabricacion','Serie','Color','Modelo','Material','Marca','Largo','Ancho','Alto','FechaVencimiento','Ubicacion','Item','Cantidad','Usuario','Id','Dia','Hora','Lote','UbicacionCodigo','UbicacionDescripcion','UsuarioAsignadoNombre','Locador','Cod2025','Cod2023','Observacion1','Observacion2','CoordinacionArea','SubunidadServicio','UnidadOrganica'];
async function compressPhoto(file){
  if(file.size<900000 && file.type==='image/jpeg')return file;
  if(!(file instanceof Blob)||file.size===0)throw Error('La fotografía guardada está vacía o dañada. Reemplácela desde Actualizar imágenes.');let bitmap;try{bitmap=await createImageBitmap(file)}catch(e){throw Error('No se puede leer la fotografía guardada. Reemplácela desde Actualizar imágenes.')}
  const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('No se pudo comprimir fotografía')),'image/jpeg',0.72));
}
// Store sync progress separately: Safari must never re-serialize old File/Blob photos.
// Read-only sync dashboard: use the metadata store to avoid rewriting Safari File/Blob values.
function formatSyncDiagnostic(d){
 if(!d)return '';
 return ['Etapa: '+(d.phase||'No disponible'),'HTTP: '+(d.httpStatus??'Sin respuesta'),'Tiempo PWA: '+(d.elapsedMs??'?')+' ms','HTTP Somee: '+(d.upstreamStatus??'No disponible'),'Tiempo Somee: '+(d.upstreamMs??'No disponible')+' ms','Solicitud: '+(d.requestId||'No disponible')].join(' | ');
}
function syncDescription(r,st){
 const code=String(r.data?.CodigoNuevo||r.data?.CodSbn||'Sin código');
 const detail=st.lastDiagnostic?' | '+formatSyncDiagnostic(st.lastDiagnostic):'';
 if(st.status==='synced')return {code,kind:'synced',label:'Enviado',reason:'Datos y fotos procesados según confirmaciones recibidas'};
 if(st.sentData)return {code,kind:'photos',label:'Fotos pendientes',reason:(st.lastError||'Los datos fueron confirmados; falta completar fotografías')+detail};
 if(st.deliveryState==='sending-unconfirmed')return {code,kind:'uncertain',label:'Reintento disponible',reason:(st.lastError||'Sin confirmación; se reintentará con el mismo identificador')+detail};
 if(st.lastError)return {code,kind:'error',label:'Error de envío',reason:st.lastError+detail};
 return {code,kind:'pending',label:'Sin enviar',reason:'Toma guardada localmente, todavía sin confirmación del servidor'};
}
let syncReportRows=[];
function drawSyncReport(){
 const counts={synced:0,error:0,uncertain:0,photos:0,pending:0};
 for(const row of syncReportRows)counts[row.kind]++;
 const totals=$('syncTotals');totals.replaceChildren();
 for(const [kind,title] of [['synced','Enviadas'],['error','Con error'],['uncertain','Por verificar'],['photos','Fotos pendientes'],['pending','Sin enviar']]){
  const box=document.createElement('div');box.className='sync-total '+kind;
  const n=document.createElement('strong');n.textContent=counts[kind];
  const label=document.createElement('span');label.textContent=title;box.append(n,label);totals.append(box);
 }
 const filter=$('syncStatusFilter').value,body=$('syncTableBody');body.replaceChildren();
 const rows=syncReportRows.filter(row=>filter==='all'||row.kind===filter);
 for(const item of rows){
  const tr=document.createElement('tr');tr.className='sync-row-'+item.kind;
  const code=document.createElement('td');code.textContent=item.code;
  const state=document.createElement('td');const badge=document.createElement('span');badge.className='sync-state '+item.kind;badge.textContent=item.label;state.append(badge);
  const reason=document.createElement('td');reason.className='sync-reason';reason.textContent=item.reason;
  const attempts=document.createElement('td');attempts.textContent=String(item.attempts);tr.append(code,state,reason,attempts);body.append(tr);
 }
 if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=4;td.textContent='No hay registros en esta categoría.';tr.append(td);body.append(tr)}
 $('syncReportInfo').textContent='Total: '+syncReportRows.length+' tomas · Mostrando: '+rows.length+' · Actualizado: '+new Date().toLocaleString('es-PE');
}
async function refreshSyncReport(){
 try{
  const records=await all('records'),rows=[];
  for(const r of records){const st=await syncState(r);rows.push({...syncDescription(r,st),attempts:st.attempts||0})}
  const order={error:0,uncertain:1,photos:2,pending:3,synced:4};
  syncReportRows=rows.sort((a,b)=>order[a.kind]-order[b.kind]||a.code.localeCompare(b.code));
  drawSyncReport();
 }catch(err){$('syncReportInfo').textContent='No se pudo leer el resumen: '+err.message}
}
$('syncStatusFilter').onchange=drawSyncReport;
$('syncRefresh').onclick=refreshSyncReport;
$('syncExportReport').onclick=()=>{
 const values=[['CodigoNuevo','Estado','Motivo','Intentos'],...syncReportRows.map(r=>[r.code,r.label,r.reason,r.attempts])];
 const csv=values.map(row=>row.map(v=>{let t=String(v??'');if(/^[=+@-]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'}).join(';')).join('\r\n');
 const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='InventarioFW_Diagnostico_'+new Date().toISOString().slice(0,10)+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
};
function isExplicitServerRejection(message){
 const m=String(message||'');
 return /(?:servidor rechaz[oó] toma|HTTP\s*200\s*:\s*ERROR|^ERROR\s*:|CODIGO\s+2026\s+DUPLICADO|NO\s+SE\s+INSERTO\s+NI\s+SE\s+ACTUALIZO)/i.test(m)&&!/Load failed|SIN CONFIRMACI[OÓ]N/i.test(m);
}
async function syncState(r){
 const st=await get('meta','delivery:'+r.id)||{id:'delivery:'+r.id,remoteId:r.remoteId||Math.floor(100000000+Math.random()*899999999),sentData:!!r.sentData,deliveryState:r.deliveryState||'',uploaded:[...(r.uploaded||[false,false,false])],status:r.status||'pending',attempts:r.attempts||0,lastError:r.lastError||'',lastDiagnostic:r.lastDiagnostic||null};
 // Correct historical classifications without touching the records or their Blob/File photos.
 if(!st.sentData&&st.deliveryState==='sending-unconfirmed'&&isExplicitServerRejection(st.lastError)){
  st.deliveryState='rejected';st.status='pending';await put('meta',st);
 }
 return st;
}
async function saveSyncState(st){await put('meta',st)}
async function uploadPendingImage(blob,id){
 const response=await fetch(CFG.imageUpload,{method:'POST',headers:{'Content-Type':blob.type||'image/jpeg','X-Inventory-Image-Id':id},body:blob,cache:'no-store',signal:AbortSignal.timeout(55000)});
 const reply=await response.text();
 let result;try{result=JSON.parse(reply)}catch{}
 const rejected=/^\s*(?:ERROR\b|FALSE\b)/i.test(reply)||result===false||result?.success===false||result?.Success===false||result?.exito===false||result?.Exito===false||Boolean(result?.error||result?.Error);
 if(response.status!==200||rejected)throw Error(id+'.jpg — HTTP '+response.status+': '+(reply||'Sin respuesta').slice(0,350));
 return reply;
}
async function sendRecord(r,st){
 if(!st.sentData){
  const body=new URLSearchParams();
  const d={...r.data,Id:r.data.Id||String(st.remoteId),Dia:r.data.Dia||new Date(r.createdAt).toLocaleDateString('es-PE'),Hora:r.data.Hora||new Date(r.createdAt).toLocaleTimeString('es-PE',{hour12:false}),TipoEquipo:''};
  for(const k of SEND_FIELDS)body.set(k,String(d[k]??''));
  // This is a metadata-only write, not a rewrite of the photo-containing record.
  st.deliveryState='sending-unconfirmed';st.lastError='';await saveSyncState(st);
  let result;
  try{result=await postToma(body)}catch(err){st.lastDiagnostic=err.diagnostic||null;if(err.confirmedRejection){st.deliveryState='rejected';st.status='pending';st.lastError=err.message;await saveSyncState(st)}throw err}
  st.lastDiagnostic=result.diagnostic;st.sentData=true;st.deliveryState='confirmed';st.status='photos-pending';await saveSyncState(st);
 }
 for(let i=0;i<(r.photos||[]).length;i++){
  if(!r.photos[i]||st.uploaded[i])continue;
  const code=r.data.CodigoNuevo,blob=await compressPhoto(r.photos[i]);
  await uploadPendingImage(blob,`${code}_${i+1}`);
  st.uploaded[i]=true;await saveSyncState(st);
  // Keep legacy photo blobs untouched: clearing them requires rewriting old File objects.
 }
 st.status='synced';await saveSyncState(st);
}
$('syncpending').onclick=async()=>{
 if(busy)return;if(!navigator.onLine)return alert('No hay conexión');
 busy=true;$('syncpending').disabled=true;$('log').textContent='';
 let processed=0,confirmed=0,errors=0,omitted=0;const incidents=[];
 try{
  const records=await all('records'),pending=[];
  for(const r of records){const st=await syncState(r);if(st.status!=='synced')pending.push({r,st})}
  for(const {r,st} of pending){
   const code=String(r.data?.CodigoNuevo||r.data?.CodSbn||'Sin código');
   processed++;
   try{await sendRecord(r,st);confirmed++}
   catch(e){
    errors++;st.attempts=(st.attempts||0)+1;st.lastError=e.message;if(e.diagnostic)st.lastDiagnostic=e.diagnostic;
    try{await saveSyncState(st)}catch(writeError){incidents.push('• '+code+' — No se pudo registrar diagnóstico: '+writeError.message)}
    incidents.push('• '+code+' — '+e.message+'\n  '+(formatSyncDiagnostic(st.lastDiagnostic)||'Sin metadatos de conexión'));
   }
  }
  log('Tomas procesadas: '+processed+'\nGuardadas y confirmadas: '+confirmed+'\nPendientes por error: '+errors+'\nOmitidas: '+omitted+'\n\nDETALLE DE INCIDENCIAS\n\n'+(incidents.join('\n')||'Sin incidencias.')+'\n\nLas tomas sin confirmar permanecen pendientes para reintento.');
  await renderRecords();
 }catch(e){log('ERROR GENERAL: '+e.message)}finally{busy=false;$('syncpending').disabled=false;await refreshSyncReport()}
};
// Dedicated image retry: never submits inventory data again.
$('syncimages').onclick=async()=>{
 if(busy)return;
 if(!navigator.onLine)return alert('Se necesita conexión para sincronizar imágenes.');
 busy=true;$('syncimages').disabled=true;$('log').textContent='Preparando fotografías pendientes…\n';
 const updateProgress=(message)=>{$('log').textContent=message+'\n';};
 const yieldUI=()=>new Promise(resolve=>setTimeout(resolve,0));
 let processed=0,confirmed=0,failed=0,omitted=0;const incidents=[];
 try{
  await yieldUI();
  const records=await all('records');
  updateProgress('Revisando '+records.length+' tomas locales…');await yieldUI();
  let scanned=0;
  for(const r of records){
   const st=await syncState(r),code=String(r.data?.CodigoNuevo||'Sin código');
   scanned++;if(scanned%20===0){updateProgress('Revisadas: '+scanned+'/'+records.length+' · Fotos enviadas: '+confirmed+' · Errores: '+failed);await yieldUI()}
   if(!st.sentData){omitted++;continue}
   const pending=(r.photos||[]).some((photo,i)=>photo&&!st.uploaded[i]);
   if(!pending)continue;
   processed++;
   updateProgress('Enviando fotografías de '+code+' ('+processed+' grupos)…');await yieldUI();
   try{
    for(let i=0;i<(r.photos||[]).length;i++){
     if(!r.photos[i]||st.uploaded[i])continue;
     const blob=await compressPhoto(r.photos[i]);
     await uploadPendingImage(blob,code+'_'+(i+1));
     st.uploaded[i]=true;await saveSyncState(st);
    }
    st.status='synced';st.lastError='';await saveSyncState(st);confirmed++;
   }catch(e){failed++;st.status='photos-pending';st.lastError=e.message;await saveSyncState(st);incidents.push('• '+code+' — '+e.message)}
  }
  const corrections=await pendingCorrections();
  for(const job of corrections){
   if(!job.photos?.some((photo,i)=>photo&&!job.uploaded?.[i]))continue;
   processed++;
   updateProgress('Enviando actualización de imágenes: '+job.code+'…');await yieldUI();
   try{await sendPhotoSet(job);job.status='synced';job.lastError='';await saveCorrectionState(job);confirmed++}
   catch(e){failed++;job.lastError=e.message;await saveCorrectionState(job);incidents.push('• '+job.code+' — '+e.message)}
  }
  log('Imágenes: grupos procesados: '+processed+'\nCompletados: '+confirmed+'\nCon error: '+failed+'\nTomas sin datos confirmados (no se enviaron fotos): '+omitted+'\n\nDETALLE DE INCIDENCIAS\n'+(incidents.join('\n')||'Sin incidencias.')+'\n\nLas fotografías sin confirmar permanecen guardadas en este iPhone.');
 }catch(e){log('ERROR GENERAL: '+e.message)}
 finally{busy=false;$('syncimages').disabled=false;/* Keep the final result visible. Large IndexedDB reads are refreshed only on demand. */}
};
// Actualización independiente: solo código nuevo y fotos, sin enviar una nueva toma.
// Store correction acknowledgements separately from Safari File/Blob objects.
async function correctionState(job){
 const state=await get('meta','correction:'+job.id);
 if(state){job.uploaded=state.uploaded;job.status=state.status;job.lastError=state.lastError}
 return job;
}
async function saveCorrectionState(job){
 await put('meta',{id:'correction:'+job.id,uploaded:[...job.uploaded],status:job.status,lastError:job.lastError||''});
}
async function pendingCorrections(){
 const jobs=await all('imageCorrections');
 for(const job of jobs)await correctionState(job);
 return jobs.filter(job=>job.status!=='synced');
}
async function sendPhotoSet(job){
 for(let i=0;i<job.photos.length;i++){
  if(!job.photos[i]||job.uploaded[i])continue;
  const blob=await compressPhoto(job.photos[i]);
  await uploadPendingImage(blob,job.code+'_'+(i+1));
  // Free only the successfully uploaded photo; persist after each confirmation.
  job.uploaded[i]=true;
  // Retain local correction copy as a precaution.
  await saveCorrectionState(job);
 }
 return job.uploaded;
}
for(const id of ['correctionPhoto','correctionQr','correctionSerie']){
 for(const suffix of ['Camera','']){
  const input=$(id+suffix);
  input.addEventListener('change',()=>{
   if(!input.files?.length)return;
   $(id+(suffix?'':'Camera')).value='';
   $(id+'Selected').textContent='✓ Fotografía lista: '+input.files[0].name;
  });
 }
}
const correctionFields=['correctionPhoto','correctionQr','correctionSerie'];
async function saveCorrectionDraft(){
 const code=$('correctionCode').value.trim();
 const photos=correctionFields.map(id=>$(id+'Camera').files[0]||$(id).files[0]||null);
 if(!photos.some(Boolean))return null;
 if(!code)throw Error('Ingrese el código nuevo');
 const stablePhotos=await Promise.all(photos.map(async p=>p?new Blob([await p.arrayBuffer()],{type:p.type||'image/jpeg'}):null));
 const item={id:crypto.randomUUID(),code,photos:stablePhotos,uploaded:[false,false,false],createdAt:new Date().toISOString(),status:'pending'};
 await put('imageCorrections',item);
 $('imageCorrectionForm').reset();
 for(const id of correctionFields)$(id+'Selected').textContent='Sin fotografía seleccionada';
 return item;
}
$('imageCorrectionForm').onsubmit=async e=>{
 e.preventDefault();if(busy)return;busy=true;
 try{const item=await saveCorrectionDraft();alert(item?'Fotografías guardadas para envío.':'Seleccione al menos una fotografía')}
 catch(err){alert('No se pudieron guardar: '+err.message)}finally{busy=false}
};
const correctionResult=document.createElement('section');
correctionResult.id='correctionResult';correctionResult.className='panel view';correctionResult.hidden=true;
$('images').after(correctionResult);
function showCorrectionResult(rows,error){
 correctionResult.replaceChildren();
 const failed=rows.filter(r=>!r.ok).length;
 const h=document.createElement('h2');h.textContent=error||failed?'Envío con incidencias':rows.length?'✓ Imágenes enviadas correctamente':'No hay imágenes pendientes';correctionResult.append(h);
 const p=document.createElement('p');p.textContent='Fotografías confirmadas: '+(rows.length-failed)+' de '+rows.length+' · Pendientes: '+failed;correctionResult.append(p);
 if(error){const msg=document.createElement('p');msg.textContent=error;correctionResult.append(msg)}
 for(const r of rows){const line=document.createElement('p');line.textContent=(r.ok?'✓ ':'✗ ')+r.name+' — '+(r.ok?'HTTP 200 confirmado':r.error);correctionResult.append(line)}
 for(const [label,action] of [[failed||error?'Reintentar pendientes':'Actualizar otro activo',()=>{show('images');if(failed||error)$('sendCorrections').click()}],['Volver al menú principal',()=>show('home')]]){const btn=document.createElement('button');btn.type='button';btn.textContent=label;btn.onclick=action;correctionResult.append(btn)}
 show('correctionResult');
}
$('sendCorrections').onclick=async()=>{
 if(busy)return;busy=true;$('sendCorrections').disabled=true;
 const rows=[];let error='';
 try{
  $('correctionLog').textContent='Guardando imágenes seleccionadas…';
  await saveCorrectionDraft();
  if(!navigator.onLine)throw Error('Sin conexión. Las imágenes guardadas permanecen pendientes.');
  const jobs=await pendingCorrections();
  for(const job of jobs){
   for(let i=0;i<job.photos.length;i++){
    if(!job.photos[i]||job.uploaded[i])continue;
    const name=job.code+'_'+(i+1)+'.jpg';
    $('correctionLog').textContent='Enviando '+name+'…';
    try{
     const blob=await compressPhoto(job.photos[i]);
     await uploadPendingImage(blob,job.code+'_'+(i+1));
     job.uploaded[i]=true;
     try{await saveCorrectionState(job)}catch(e){job.uploaded[i]=false;throw e}
     rows.push({name,ok:true});
    }catch(e){rows.push({name,ok:false,error:e.message});job.lastError=e.message;await saveCorrectionState(job)}
   }
   if(job.photos.every((p,i)=>!p||job.uploaded[i])){job.status='synced';await saveCorrectionState(job)}
  }
 }catch(e){error=e.message}finally{busy=false;$('sendCorrections').disabled=false;showCorrectionResult(rows,error)}
};
// Export is read-only: never mutates IndexedDB or attempts a network upload.
async function exportTomas(){
 const button=$('exportTomas');button.disabled=true;
 try{
  const records=await all('records');
  if(!records.length){alert('No hay tomas guardadas en este dispositivo.');return}
  const fields=[...new Set(records.flatMap(r=>Object.keys(r.data||{})))].sort();
  const headers=['IdLocal','IdEnvio','FechaRegistro','Estado','DatosEnviados','Intentos','UltimoError','EstadoEntrega','FotoActivoGuardada','FotoQRGuardada','FotoSerieGuardada','FotoActivoEnviada','FotoQREnviada','FotoSerieEnviada',...fields];
  const escapeCSV=v=>{let t=String(v??'');if(/^[=+@-]/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"';};
  const lines=[headers.map(escapeCSV).join(';')];
  for(const r of records){
   const st=await syncState(r);
   const values=[r.id,st.remoteId,r.createdAt,st.status,st.sentData,st.attempts||0,st.lastError||'',st.deliveryState||'',...[0,1,2].map(i=>r.photos?.[i]?'SI':'NO'),...[0,1,2].map(i=>st.uploaded?.[i]?'SI':'NO'),...fields.map(k=>r.data?.[k]??'')];
   lines.push(values.map(escapeCSV).join(';'));
  }
  const blob=new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='InventarioFW_Tomas_'+new Date().toISOString().slice(0,10)+'.csv';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  $('exportInfo').textContent='Exportación preparada: '+records.length+' tomas. No se alteraron los registros ni las fotografías.';
 }catch(err){alert('Error al exportar tomas: '+err.message)}finally{button.disabled=false}
}
$('exportTomas').onclick=exportTomas;
$('homeSendToma').onclick=()=>{show('sync');$('syncpending').click()};
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(console.warn);
