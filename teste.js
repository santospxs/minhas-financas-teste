/* Só existe no site de teste. Separa o que fica guardado no navegador (o endereço base é o mesmo do app real) e mostra a faixa TESTE. */
(function(){var P=Storage.prototype,X='TESTE:';['getItem','setItem','removeItem'].forEach(function(n){var o=P[n];P[n]=function(k,v){return n==='setItem'?o.call(this,X+k,v):o.call(this,X+k)}});P.clear=function(){};
var c=window.FINANCAS_CONFIG||{};if(c.SUPABASE_URL==="https://zrvrnivqpyfaidjumfwt.supabase.co"){window.FINANCAS_CONFIG={};alert('Site de teste apontando para o banco real. Parado.')}
document.title='TESTE - Minhas Finanças';
document.addEventListener('DOMContentLoaded',function(){var b=document.createElement('div');b.id='fz-teste';b.textContent='TESTE';b.style.cssText='position:fixed;left:6px;top:50%;z-index:100000;background:#d32f2f;color:#fff;font:700 11px/1 system-ui;padding:8px 4px;border-radius:6px;writing-mode:vertical-rl;pointer-events:none;opacity:.85';document.body.appendChild(b)})})();
