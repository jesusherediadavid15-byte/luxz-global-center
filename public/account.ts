import { createClient } from '@supabase/supabase-js';
import { closePanel, openPanel } from './ui-panel';
import { clearFieldError, setFieldError } from './form-feedback';
import { readPublicConfigResponse } from './public-config-response';
import {
 loadWalletDeposits,
 WALLET_DEPOSITS_MISSING_CODES_MESSAGE
} from './wallet-deposits';
import { verifyBinanceDeposit } from './wallet-binance-verify';
import { bindBinanceQrImage, copyBinancePayId } from './binance-pay-info';
import { createBinancePaymentPoller } from './wallet-binance-poller';
import { registerAccountSessionBridge } from './account-session';

(() => {
 type AccountElement = HTMLElement & { value: string; checked: boolean };
 const $ = <T extends AccountElement = AccountElement>(id: string): T =>
  document.getElementById(id) as T;
 const panel=$('accountPanel'),backdrop=$('accountBackdrop'); let client=null,user=null,profile=null;
 const msg=(id,text)=>{const el=$(id);if(el)el.textContent=text||''};
 function validateAuth(signup=false){
  const email=$('authEmail'),username=$('authUsername'),password=$('authPassword');
  [email,username,password].forEach(clearFieldError);
  if(!email.value.trim()){setFieldError(email,'Escribe tu correo electrónico.');return false;}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())){setFieldError(email,'Escribe un correo electrónico válido.');return false;}
  if(signup&&username.value.trim().length<3){setFieldError(username,'El nombre de usuario debe tener al menos 3 caracteres.');return false;}
  if(password.value.length<8){setFieldError(password,'La contraseña debe tener al menos 8 caracteres.');return false;}
  return true;
 }
 panel.addEventListener('input',event=>{if(event.target instanceof HTMLElement)clearFieldError(event.target)});
 panel.addEventListener('change',event=>{if(event.target instanceof HTMLElement)clearFieldError(event.target)});
 $('accountOpen').addEventListener('click',event=>{openPanel(panel,backdrop,event.currentTarget as HTMLButtonElement);if(client)refreshSession();});$('accountClose').onclick=()=>{binancePoller.stop();closePanel();};
 function showAuth(){ $('accountAuth').hidden=false;$('accountContent').hidden=true; }
 function showAccount(){ $('accountAuth').hidden=true;$('accountContent').hidden=false; }
 async function init(){
  if(!createClient){msg('authStatus','No se pudo cargar el módulo de cuenta. Comprueba tu conexión.');return;}
  try{const response=await fetch('/.netlify/functions/public-config');const cfg=await readPublicConfigResponse(response);client=createClient(cfg.url,cfg.key);const {data:{session}}=await client.auth.getSession();if(session)await loadAccount();}
  catch(error){msg('authStatus',error instanceof Error?error.message:'No se pudo conectar con Supabase.');}
 }
 async function refreshSession(){if(!client)return;const {data:{session}}=await client.auth.getSession();if(session)await loadAccount();else showAuth();}
 $('signupButton').onclick=async()=>{if(!validateAuth(true))return;if(!client)return msg('authStatus','Supabase aún no está conectado.');const email=$('authEmail').value.trim(),password=$('authPassword').value,username=$('authUsername').value.trim();$('authPassword').setAttribute('autocomplete','new-password');msg('authStatus','Creando cuenta…');const {data,error}=await client.auth.signUp({email,password,options:{data:{username}}});if(error)return msg('authStatus',error.message);if(data.session)await loadAccount();else msg('authStatus','Cuenta creada. Revisa tu correo para confirmar el registro y luego inicia sesión.');};
 $('loginButton').onclick=async()=>{if(!validateAuth())return;if(!client)return msg('authStatus','Supabase aún no está conectado.');$('authPassword').setAttribute('autocomplete','current-password');msg('authStatus','Iniciando sesión…');const {error}=await client.auth.signInWithPassword({email:$('authEmail').value.trim(),password:$('authPassword').value});if(error)return msg('authStatus',error.message);await loadAccount();};
 $('logoutButton').onclick=async()=>{binancePoller.stop();await client.auth.signOut();user=null;profile=null;showAuth();msg('authStatus','Has cerrado sesión.');};
 async function loadAccount(){const {data:{user:u}}=await client.auth.getUser();if(!u){showAuth();return;}user=u;showAccount();$('accountUserLabel').textContent=u.email||'';const {data:p}=await client.from('profiles').select('username').eq('id',u.id).maybeSingle();profile=p||{};$('profileUsername').value=profile.username||u.user_metadata?.username||'';$('walletCountry').value=$('country')?.value||'AR';updateWalletMethods();await Promise.all([loadWallet(),loadOrders(),loadNotices(),loadGems(),loadMissions()]);}
 async function loadOrders(){const el=$('ordersList');const {data,error}=await client.from('orders').select('id,game_name,product_name,status,total_usdt,created_at').order('created_at',{ascending:false}).limit(30);if(error){el.innerHTML='<p>Los pedidos aparecerán aquí cuando el sistema de compras esté conectado.</p>';return;}el.innerHTML=data.length?data.map(x=>`<div class="account-row"><b>${safe(x.game_name)} · ${safe(x.product_name)}</b><small>${safe(x.status)} · ${new Date(x.created_at).toLocaleString('es-AR')}</small></div>`).join(''):'<p>Todavía no tienes pedidos registrados.</p>';}
 async function loadNotices(){const el=$('noticesList');const {data,error}=await client.from('notifications').select('title,body,created_at,read_at').order('created_at',{ascending:false}).limit(30);if(error){el.innerHTML='<p>Los avisos estarán disponibles cuando se active el sistema.</p>';return;}el.innerHTML=data.length?data.map(x=>`<div class="account-row"><b>${safe(x.title)}</b><small>${safe(x.body||'')} · ${new Date(x.created_at).toLocaleString('es-AR')}</small></div>`).join(''):'<p>No tienes avisos nuevos.</p>';}
 async function loadGems(){const {data,error}=await client.from('gem_transactions').select('amount,reason,created_at').order('created_at',{ascending:false}).limit(30);if(error){$('gemBalance').textContent='0';$('gemsHistory').innerHTML='<p>El historial estará disponible al activar las tablas de Supabase.</p>';return;}const balance=(data||[]).reduce((n,x)=>n+Number(x.amount),0);$('gemBalance').textContent=balance.toLocaleString('es-AR')+' 💎';$('gemsHistory').innerHTML=data.length?data.map(x=>`<div class="account-row"><b>${Number(x.amount)>0?'+':''}${Number(x.amount)} gemas</b><small>${safe(x.reason)} · ${new Date(x.created_at).toLocaleString('es-AR')}</small></div>`).join(''):'<p>Sin movimientos todavía.</p>';}
 async function loadMissions(){const el=$('missionsList');const {data,error}=await client.from('gem_missions').select('title,description,reward_gems,active').eq('active',true).order('sort_order');if(error){el.innerHTML='<p>Las misiones aparecerán aquí cuando se configure la base de datos.</p>';return;}el.innerHTML=data.length?data.map(x=>`<div class="account-row"><b>${safe(x.title)} · ${Number(x.reward_gems)} gemas</b><small>${safe(x.description||'')}</small></div>`).join(''):'<p>Próximamente anunciaremos las misiones.</p>';}

 function setWalletInstructions(){const method=$('walletMethod').value;const info=$('walletInstructions');info.textContent=method==='Binance'?'Binance Pay · ID de destinatario: 1263548233. Envía el monto exacto en USDT e incluye el código LXZ que genere la solicitud en la nota del pago. Detectaremos tu pago automáticamente y te avisaremos aquí y en Avisos.':'Mercado Pago Argentina: los datos oficiales de transferencia y el procedimiento de comprobante se habilitarán cuando estén configurados. El código LXZ identifica tu solicitud, pero no confirma el pago.';}
 let activeDepositCode='';
 const binancePoller=createBinancePaymentPoller({
  check:async code=>{
   if(!client||!user)return {approved:false,pending:false,message:'Inicia sesión para verificar tu pago.'};
   const {data:{session}}=await client.auth.getSession();
   return verifyBinanceDeposit(session?.access_token||'',code);
  },
  onUpdate:async(_code,result)=>{
   if(result.approved){
    msg('walletStatus','✅ '+result.message);
    $('verifyDepositButton').hidden=true;
    await Promise.all([loadWallet(),loadNotices()]);
   }else if(!result.pending){
    msg('walletStatus',result.message);
   }
  }
 });
 bindBinanceQrImage(document.getElementById('walletBinanceQr') as HTMLImageElement|null,document.getElementById('walletBinanceQrFallback'));
 document.getElementById('copyWalletBinanceId')?.addEventListener('click',event=>copyBinancePayId(event.currentTarget as HTMLButtonElement));
 async function handleVerifyDeposit(code:string,trigger?:HTMLButtonElement){
  if(!client||!user)return msg('walletStatus','Inicia sesión para verificar tu depósito.');
  if(!code)return;
  const originalLabel=trigger?.textContent||'';
  if(trigger){trigger.disabled=true;trigger.textContent='Verificando…';}
  msg('walletStatus','Consultando Binance Pay…');
  try{
   const {data:{session}}=await client.auth.getSession();
   const result=await verifyBinanceDeposit(session?.access_token||'',code);
   if(result.approved){
    binancePoller.stop();
    msg('walletStatus','✅ '+result.message);
    $('verifyDepositButton').hidden=true;
    await Promise.all([loadWallet(),loadNotices()]);
   }else{
    msg('walletStatus',result.message);
    if(result.pending)binancePoller.start(code);
   }
  }finally{
   if(trigger){trigger.disabled=false;trigger.textContent=originalLabel;}
  }
 }
 $('verifyDepositButton').onclick=()=>handleVerifyDeposit(activeDepositCode,document.getElementById('verifyDepositButton') as HTMLButtonElement|undefined);
 $('depositsList').addEventListener('click',event=>{
  const target=event.target;
  if(!(target instanceof HTMLButtonElement))return;
  const code=target.dataset.verifyCode;
  if(code)handleVerifyDeposit(code,target);
 });
 function updateWalletMethods(){const c=$('walletCountry').value;const m=$('walletMethod');m.innerHTML=c==='AR'?'<option>Binance</option><option>Mercado Pago</option>':'<option>Binance</option>';setWalletInstructions();}
 async function loadWallet(){
  const deposits=$('depositsList'),history=$('walletHistory');
  const {data:tx,error}=await client.from('wallet_transactions').select('amount_usdt,transaction_type,description,created_at').order('created_at',{ascending:false}).limit(50);
  if(error){$('walletBalance').textContent='— USDT';history.innerHTML='<p>Comprueba que WALLET_MIGRATION.sql esté instalado en Supabase.</p>';}
  else{const balance=(tx||[]).reduce((sum,x)=>sum+Number(x.amount_usdt),0);$('walletBalance').textContent=balance.toFixed(2)+' USDT';history.innerHTML=tx.length?tx.map(x=>`<div class="account-row"><b>${Number(x.amount_usdt)>0?'+':''}${Number(x.amount_usdt).toFixed(2)} USDT · ${safe(x.transaction_type)}</b><small>${safe(x.description)} · ${new Date(x.created_at).toLocaleString('es-AR')}</small></div>`).join(''):'<p>Sin movimientos todavía.</p>';}
  const depositsResult=await loadWalletDeposits(client);
  if(depositsResult.errorMessage){deposits.innerHTML=`<p>${safe(depositsResult.errorMessage)}</p>`;return;}
  const migrationNotice=depositsResult.missingCodeColumns?`<p>${safe(WALLET_DEPOSITS_MISSING_CODES_MESSAGE)}</p>`:'';
  const rows=depositsResult.deposits.length?depositsResult.deposits.map(x=>{const canVerify=x.method==='Binance'&&x.status==='pendiente'&&Boolean(x.deposit_code);return `<div class="account-row"><b>${Number(x.amount_usdt).toFixed(2)} USDT · ${safe(x.method)}</b><small>${safe(x.country)} · ${safe(x.status)}${x.deposit_code?' · Código: '+safe(x.deposit_code):''}${x.expires_at?' · Vence: '+new Date(x.expires_at).toLocaleString('es-AR'):''}${x.payment_reference?' · Ref.: '+safe(x.payment_reference):''} · ${new Date(x.created_at).toLocaleString('es-AR')}</small>${canVerify?`<button type="button" class="secondary-btn" data-verify-code="${safe(x.deposit_code)}">Verificar pago</button>`:''}</div>`;}).join(''):'<p>No tienes solicitudes de depósito.</p>';
  deposits.innerHTML=migrationNotice+rows;
 }
 $('walletCountry').onchange=updateWalletMethods;$('walletMethod').onchange=setWalletInstructions;
 $('requestDepositButton').onclick=async()=>{if(!client||!user)return msg('walletStatus','Inicia sesión para solicitar una recarga.');const amountInput=$('walletAmount');clearFieldError(amountInput);const amount=Number(amountInput.value);if(!Number.isFinite(amount)||amount<0.10){setFieldError(amountInput,'Introduce un monto de al menos 0.10 USDT.');return}if(amount>10000){setFieldError(amountInput,'El monto máximo permitido es 10.000 USDT.');return}const country=$('walletCountry').value,method=$('walletMethod').value;msg('walletStatus','Generando tu código único…');const {data,error}=await client.rpc('create_wallet_deposit_with_code',{p_country:country,p_method:method,p_amount_usdt:amount});if(error)return msg('walletStatus','No se pudo generar el código. Primero debe instalarse WALLET_CODES_MIGRATION.sql en Supabase. '+error.message);const created=Array.isArray(data)?data[0]:data;if(!created?.deposit_code)return msg('walletStatus','La solicitud se creó, pero no recibimos el código. Actualiza la página y revisa Mis depósitos.');$('walletReference').value='';activeDepositCode=created.deposit_code;$('walletCodeValue').textContent=created.deposit_code;$('walletCodeExpiry').textContent='Vence: '+new Date(created.expires_at).toLocaleString('es-AR');const isBinance=method==='Binance';$('verifyDepositButton').hidden=!isBinance;$('walletBinanceCard').hidden=!isBinance;$('walletCodeBox').hidden=false;if(isBinance){binancePoller.start(created.deposit_code);msg('walletStatus','Código generado. Escanea el QR o envía el monto exacto al ID 1263548233 con este código en la nota. Esperando confirmación automática…');}else{binancePoller.stop();msg('walletStatus','Código generado. Tu depósito sigue pendiente: el saldo no se acredita automáticamente.');}await loadWallet();};
 function safe(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 const tabs=Array.from(document.querySelectorAll<HTMLButtonElement>('.account-tabs [role="tab"]'));
 function activateTab(tab:HTMLButtonElement,focus=false){tabs.forEach(button=>{const selected=button===tab;button.classList.toggle('active',selected);button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;const panelId=button.getAttribute('aria-controls');const section=panelId?document.getElementById(panelId):null;if(section)section.hidden=!selected;});if(focus)tab.focus();}
 tabs.forEach(tab=>{tab.addEventListener('click',()=>activateTab(tab));tab.addEventListener('keydown',event=>{const index=tabs.indexOf(tab);let next:number;switch(event.key){case'ArrowRight':next=(index+1)%tabs.length;break;case'ArrowLeft':next=(index-1+tabs.length)%tabs.length;break;case'Home':next=0;break;case'End':next=tabs.length-1;break;default:return;}event.preventDefault();activateTab(tabs[next],true);});});
 $('saveProfileButton').onclick=async()=>{if(!client||!user)return;const input=$('profileUsername'),username=input.value.trim();clearFieldError(input);if(username.length<3)return setFieldError(input,'El nombre debe tener al menos 3 caracteres.');const {error}=await client.from('profiles').upsert({id:user.id,username,updated_at:new Date().toISOString()});msg('settingsStatus',error?error.message:'Nombre de usuario actualizado.');if(!error)$('accountUserLabel').textContent=username+' · '+user.email;};
 $('changeEmailButton').onclick=async()=>{const input=$('newEmail'),email=input.value.trim();clearFieldError(input);if(!email)return setFieldError(input,'Escribe el nuevo correo electrónico.');if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return setFieldError(input,'Escribe un correo electrónico válido.');const {error}=await client.auth.updateUser({email});msg('settingsStatus',error?error.message:'Te enviamos un correo para confirmar el cambio.');};
 $('changePasswordButton').onclick=async()=>{const input=$('newPassword'),password=input.value;clearFieldError(input);if(password.length<8)return setFieldError(input,'La contraseña debe tener al menos 8 caracteres.');const {error}=await client.auth.updateUser({password});msg('settingsStatus',error?error.message:'Contraseña actualizada correctamente.');if(!error)input.value='';};
 client?.auth?.onAuthStateChange?.((_event,session)=>{if(!session){user=null;showAuth();}});
 registerAccountSessionBridge({
  getAccessToken:async()=>{
   if(!client)return null;
   const {data:{session}}=await client.auth.getSession();
   return session?.access_token||null;
  },
  refreshAccountData:async()=>{
   if(!client||!user)return;
   await Promise.all([loadWallet(),loadOrders(),loadNotices()]);
  }
 });
 init();
})();
