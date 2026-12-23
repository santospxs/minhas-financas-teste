/* Minhas Finanças — adaptador Supabase
 * Faz o app funcionar fora do Claude sem alterar o código do app:
 * recria `claude.use('db')` (documentos + onSnapshot) e `claude.use('downloads')`.
 * Segurança: usa SOMENTE a chave pública (anon) de config.js. A proteção real dos dados
 * é o RLS do banco (schema.sql). NUNCA coloque a chave service_role em nenhum arquivo do site.
 */
(function(){
'use strict';
var CFG=window.FINANCAS_CONFIG||{};
var TABLE='docs';
function fail(msg){var o=document.getElementById('fz-erro');if(!o){o=document.createElement('div');o.id='fz-erro';o.style.cssText='position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--bg,#E7EBE0);color:var(--tx,#1f2a14);font-family:inherit;text-align:center;font-size:15px;line-height:1.5';document.body.appendChild(o)}o.textContent=msg}
function checkCfg(){
  if(!CFG.SUPABASE_URL||!CFG.SUPABASE_ANON_KEY||/COLE_AQUI|SEU-PROJETO/.test(CFG.SUPABASE_URL+CFG.SUPABASE_ANON_KEY)){fail('Falta configurar o arquivo config.js (URL e chave anon do Supabase). Veja o LEIAME.');return false}
  if(/service_role/i.test(CFG.SUPABASE_ANON_KEY)||/^\s*sb_secret_/i.test(CFG.SUPABASE_ANON_KEY)||(function(){try{return JSON.parse(atob(CFG.SUPABASE_ANON_KEY.split('.')[1])).role==='service_role'}catch(e){return false}})()){fail('ERRO DE SEGURANÇA: config.js contém uma chave secreta (service_role / sb_secret). Troque pela chave pública (publishable / anon).');return false}
  return true;
}
var sb=null,uid=null,cache=new Map(),listeners=[],ready=null,chan=null,own=new Map();
/* own: path -> JSON das últimas gravações feitas aqui. O Supabase devolve cada gravação como evento em tempo real;
   ignorar esses "ecos" evita que um eco atrasado sobrescreva uma alteração mais nova. */
function mark(path,json){var a=own.get(path)||[];a.push(json);if(a.length>20)a.shift();own.set(path,a)}
function isEcho(path,data){var a=own.get(path);if(!a)return false;var j=JSON.stringify(data),i=a.indexOf(j);if(i<0)return false;a.splice(i,1);return true}

/* só avisa quem depende do que mudou (paths); sem paths, avisa todos */
function notify(paths){listeners.slice().forEach(function(l){if(!paths||paths.some(function(p){return l.pre?p.indexOf(l.pre)===0:p===l.key}))l.fn()})}
function snapDoc(path){var has=cache.has(path);return{exists:has,id:path.split('/').pop(),data:function(){return has?JSON.parse(JSON.stringify(cache.get(path))):undefined}}}
function snapCol(col){var pre=col+'/',docs=[];cache.forEach(function(v,k){if(k.indexOf(pre)===0&&k.indexOf('/',pre.length)<0){docs.push({id:k.slice(pre.length),exists:true,data:function(){return JSON.parse(JSON.stringify(v))}})}});docs.sort(function(a,b){return a.id<b.id?-1:a.id>b.id?1:0});return{docs:docs,size:docs.length,empty:!docs.length}}

async function fetchAll(){
  var out=[],from=0,step=1000;
  for(;;){
    var r=await sb.from(TABLE).select('path,data').order('path').range(from,from+step-1);
    if(r.error)throw Object.assign(r.error,{status:r.status||r.error.status});
    out=out.concat(r.data);if(r.data.length<step)break;from+=step;
  }
  var m=new Map();out.forEach(function(x){m.set(x.path,x.data)});
  return m;
}
async function loadAll(){cache=await fetchAll()}
function subscribe(){
  if(chan)return;
  chan=sb.channel('docs-'+uid).on('postgres_changes',{event:'*',schema:'public',table:TABLE,filter:'user_id=eq.'+uid},function(p){
    if(p.eventType==='DELETE'){var o=p.old||{};if(!o.path||(o.user_id&&o.user_id!==uid))return;if(isEcho(o.path,'__del__'))return;cache.delete(o.path)}
    else if(p.new&&p.new.path){if(isEcho(p.new.path,p.new.data))return;cache.set(p.new.path,p.new.data)}
    else return;
    notify([(p.new&&p.new.path)||(p.old&&p.old.path)]);remoteNote();
  }).subscribe(function(st){
    if(st==='SUBSCRIBED'){resync('canal')}
    else if(st==='CHANNEL_ERROR'||st==='TIMED_OUT'||st==='CLOSED'){/* a reconexão traz SUBSCRIBED de novo; ao voltar ao app ou à internet ressincronizamos */}
  });
}

/* ---------- sincronização: avisos e ressincronização ---------- */
var inflight=0,lastSync=0,noteAt=0,syncing=false;
function say(msg){try{if(typeof window.toast==='function')window.toast(msg)}catch(e){}}
function remoteNote(){var t=Date.now();if(t-noteAt<4000)return;noteAt=t;say('Atualizado: alguém (outro aparelho seu) alterou dados.')}
/* Busca tudo de novo e só troca o que está na tela se algo for diferente.
   Não roda enquanto há gravação em andamento (para não desfazer uma alteração que ainda está sendo salva). */
async function resync(why){
  if(!sb||!uid||syncing)return;
  if(inflight>0){setTimeout(function(){resync(why)},800);return}
  var t=Date.now();if(why!=='canal'&&t-lastSync<1000)return;
  syncing=true;
  try{
    var m=await fetchAll();
    if(inflight>0){syncing=false;setTimeout(function(){resync(why)},800);return}
    var changed=m.size!==cache.size;
    if(!changed){m.forEach(function(v,k){if(!changed&&JSON.stringify(cache.get(k))!==JSON.stringify(v))changed=true})}
    lastSync=Date.now();
    if(changed){cache=m;notify();if(why!=='canal'||ready_once)say('Dados atualizados (houve mudanças em outro aparelho).')}
    ready_once=true;
  }catch(e){/* sem internet agora: tenta de novo quando voltar */}
  syncing=false;
}
var ready_once=false;
function offBanner(on){
  var b=document.getElementById('fz-off');
  if(!on){if(b)b.remove();return}
  if(b)return;
  b=document.createElement('div');b.id='fz-off';b.setAttribute('role','status');
  b.style.cssText='position:fixed;left:0;right:0;top:0;z-index:99998;padding:max(6px,env(safe-area-inset-top)) 12px 6px;text-align:center;font-size:12.5px;font-weight:600;background:#B3302F;color:#fff';
  b.textContent='Sem internet — o que você alterar agora pode não ser salvo.';
  document.body.appendChild(b);
}
window.addEventListener('offline',function(){offBanner(true)});
window.addEventListener('online',function(){offBanner(false);resync('online')});
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')resync('voltou')});
if(typeof navigator!=='undefined'&&navigator.onLine===false){document.addEventListener('DOMContentLoaded',function(){offBanner(true)})}

/* ---------- entrada: sessão, login e primeira carga (as telas ficam em entrada.js) ---------- */
/* nada fica esperando para sempre: passou do prazo, vira erro e a pessoa pode tentar de novo */
function prazo(p,ms){return new Promise(function(ok,no){var t=setTimeout(function(){no(Object.assign(new Error('prazo'),{prazo:true}))},ms);Promise.resolve(p).then(function(v){clearTimeout(t);ok(v)},function(e){clearTimeout(t);no(e)})})}
/* que tipo de problema foi: senha | muitas | net | resp | fora | sessao | outro */
function motivo(e){
  var s=+(e&&e.status)||0,c=String(e&&e.code||''),m=String(e&&(e.message||e.details)||e||'');
  if(typeof navigator!=='undefined'&&navigator.onLine===false)return 'net';
  if(c==='invalid_credentials'||/invalid login credentials/i.test(m))return 'senha';
  if(s===429||/rate.?limit/i.test(c))return 'muitas';
  if(s>=500)return 'fora';
  if(e&&e.prazo||/failed to fetch|networkerror|load failed|network request|fetch failed/i.test(m)||(e&&e.name==='AuthRetryableFetchError'))return 'resp';
  if(s===401||c==='PGRST301'||c==='PGRST303'||/jwt|refresh.?token|session.*(missing|not found)/i.test(c+' '+m))return 'sessao';
  return 'outro';
}
/* sai só neste aparelho; funciona mesmo sem internet */
async function sairDaqui(){
  try{await prazo(sb.auth.signOut({scope:'local'}),4000)}catch(e){}
  try{Object.keys(localStorage).forEach(function(k){if(/sb-.+-auth-token/.test(k))localStorage.removeItem(k.replace(/^TESTE:/,''))})}catch(e){}
}
async function entrar(email,senha){
  try{var r=await prazo(sb.auth.signInWithPassword({email:email,password:senha}),20000);if(r.error)throw r.error;uid=r.data.session.user.id;return null}
  catch(e){console.warn('login:',e&&(e.code||e.message));var t=motivo(e);return t==='sessao'?'senha':t}
}
/* só termina com a pessoa dentro e os dados carregados */
async function entrada(){
  for(;;){
    try{
      if(!uid){var g=await prazo(sb.auth.getSession(),15000);if(g.error&&motivo(g.error)!=='sessao')throw g.error;if(g.data.session)uid=g.data.session.user.id;else await window.FZT.login(entrar)}
      await prazo(loadAll(),30000);
      window.FZT.fecha();return;
    }catch(e){
      console.warn('carregar:',e&&(e.code||e.message));
      var t=motivo(e);
      if(t==='sessao'){await sairDaqui();uid=null;window.FZT.fecha();continue}
      if(await window.FZT.falha(t)==='sair'){await sairDaqui();uid=null;window.FZT.fecha();await window.FZT.login(entrar)}
    }
  }
}

async function init(){
  if(!checkCfg())throw new Error('config');
  if(!window.supabase||!window.supabase.createClient){await window.FZT.falha('lib');location.reload();return new Promise(function(){})}
  sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true}});
  await entrada();
  sb.auth.onAuthStateChange(function(ev){if(ev==='SIGNED_OUT')location.reload()});
  subscribe();
}

var db={
  /* várias gravações de uma vez: ops=[{path,data}|{path,del:true}]. Um pedido grava até 500 documentos (ou todos, ou nenhum);
     as exclusões vão por último, para nada sumir se a gravação falhar. */
  batch:async function(ops,onP){
    var m=new Map();ops.forEach(function(o){m.delete(o.path);m.set(o.path,o)});
    var L=Array.from(m.values()),prev=new Map(),done=new Set(),paths=L.map(function(o){return o.path});
    L.forEach(function(o){prev.set(o.path,{had:cache.has(o.path),v:cache.get(o.path)});
      if(o.del){cache.delete(o.path);mark(o.path,'"__del__"')}else{o.clean=JSON.parse(JSON.stringify(o.data===undefined?null:o.data));cache.set(o.path,o.clean);mark(o.path,JSON.stringify(o.clean))}});
    notify(paths);
    var now=new Date().toISOString(),sets=L.filter(function(o){return !o.del}),dels=L.filter(function(o){return o.del}),i,c,r;
    var fin=function(c){c.forEach(function(o){done.add(o.path)});if(onP)try{onP(done.size,L.length)}catch(e){}};
    inflight++;
    try{
      for(i=0;i<sets.length;i+=500){c=sets.slice(i,i+500);r=await sb.from(TABLE).upsert(c.map(function(o){return{user_id:uid,path:o.path,data:o.clean,updated_at:now}}),{onConflict:'user_id,path'});if(r.error)throw r.error;fin(c)}
      for(i=0;i<dels.length;i+=100){c=dels.slice(i,i+100);r=await sb.from(TABLE).delete().eq('user_id',uid).in('path',c.map(function(o){return o.path}));if(r.error)throw r.error;fin(c)}
    }catch(e){
      var back=[];prev.forEach(function(p,k){if(done.has(k))return;back.push(k);if(p.had)cache.set(k,p.v);else cache.delete(k)});notify(back);throw e
    }finally{inflight--}
  },
  doc:function(path){return{
    set:async function(data){
      var clean=JSON.parse(JSON.stringify(data===undefined?null:data)),prev=cache.get(path),had=cache.has(path);
      cache.set(path,clean);mark(path,JSON.stringify(clean));notify([path]);
      inflight++;var r;
      try{r=await sb.from(TABLE).upsert({user_id:uid,path:path,data:clean,updated_at:new Date().toISOString()},{onConflict:'user_id,path'})}
      catch(e){r={error:e}}finally{inflight--}
      if(r.error){if(had)cache.set(path,prev);else cache.delete(path);notify([path]);throw r.error}
    },
    delete:async function(){
      var prev=cache.get(path),had=cache.has(path);cache.delete(path);mark(path,'"__del__"');notify([path]);
      inflight++;var r;
      try{r=await sb.from(TABLE).delete().eq('user_id',uid).eq('path',path)}
      catch(e){r={error:e}}finally{inflight--}
      if(r.error){if(had)cache.set(path,prev);notify([path]);throw r.error}
    },
    onSnapshot:function(cb){var fn=function(){cb(snapDoc(path))},l={key:path,fn:fn};listeners.push(l);setTimeout(fn,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}
  }},
  collection:function(col){return{
    onSnapshot:function(cb){var fn=function(){cb(snapCol(col))},l={pre:col+'/',fn:fn};listeners.push(l);setTimeout(fn,0);return function(){listeners=listeners.filter(function(x){return x!==l})}}
  }}
};

function download(o){
  var name=o.filename,type=/\.csv$/i.test(name)?'text/csv;charset=utf-8':/\.json$/i.test(name)?'application/json;charset=utf-8':'text/plain;charset=utf-8';
  var parts=/\.csv$/i.test(name)?['﻿',o.data]:[o.data];
  var url=URL.createObjectURL(new Blob(parts,{type:type})),a=document.createElement('a');
  a.href=url;a.download=name;document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(url);a.remove()},1500);
}

window.claude={use:async function(name){
  if(name==='db'){if(!ready)ready=init();await ready;return db}
  if(name==='downloads')return{save:async function(o){download(o)}};
  throw new Error('capacidade desconhecida: '+name);
}};
window.financasSair=function(){return sb?sb.auth.signOut().then(function(r){if(r&&r.error)return sairDaqui().then(function(){location.reload()})}):Promise.resolve()};
})();
