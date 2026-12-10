// FN · painel de leads (servido pelo Worker, só depois da verificação do Cloudflare Access)
export function adminPage(user) {
  const who = String(user || "").replace(/[<>&"]/g, "");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Leads · Desafio Reset Metabólico</title>
<style>
@font-face{font-family:Outfit;font-weight:100 900;font-display:swap;src:url(/assets/fonts/outfit-latin-wght-normal.woff2) format("woff2")}
:root{--p:#6b4371;--o:#e78a43;--peach:#fce7d4;--line:#eadfe9}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 Outfit,system-ui,sans-serif;color:#2b2230;background:#fbf7f4}
header{background:var(--p);color:#fff;padding:14px 24px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
header h1{font-size:18px;margin:0;font-weight:600}header span{font-size:13px;opacity:.85}
main{max-width:1280px;margin:0 auto;padding:20px 24px 48px}
.stats{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.stat{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 16px;min-width:150px}
.stat b{display:block;font-size:26px;color:var(--p);font-variant-numeric:tabular-nums}.stat small{color:#7a6a7d}
form.f{display:flex;gap:10px;flex-wrap:wrap;align-items:end;background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:14px}
label{display:grid;gap:3px;font-size:12px;color:#7a6a7d}
input,select{font:inherit;padding:7px 10px;border:1px solid #d9c9d6;border-radius:8px;background:#fff;min-width:150px}
button,.btn{font:inherit;font-weight:500;border:0;border-radius:999px;padding:8px 16px;cursor:pointer;background:var(--o);color:#fff;text-decoration:none;display:inline-block}
.ghost{background:#fff;color:var(--p);border:1px solid #d9c9d6}
.wrap{background:#fff;border:1px solid var(--line);border-radius:10px;overflow:auto}
table{border-collapse:collapse;width:100%;font-size:13.5px}
th,td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{background:var(--peach);color:var(--p);font-weight:600;position:sticky;top:0}
td.num{font-variant-numeric:tabular-nums;color:#7a6a7d}
tr:hover td{background:#fffaf6}
.pager{display:flex;gap:10px;align-items:center;justify-content:flex-end;margin-top:10px;font-size:13px;color:#7a6a7d}
details.imp{margin-top:28px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 16px}
details.imp summary{cursor:pointer;color:var(--p);font-weight:600}
#msg{margin-left:8px;font-size:13px}
.empty{padding:28px;text-align:center;color:#7a6a7d}
</style></head><body>
<header><h1>Leads · Desafio Reset Metabólico</h1><span>${who}</span></header>
<main>
  <div class="stats">
    <div class="stat"><b id="s-total">…</b><small>cadastros (filtro atual)</small></div>
    <div class="stat"><b id="s-unique">…</b><small>e-mails únicos</small></div>
  </div>
  <form class="f" id="f">
    <label>E-mail contém<input name="q" type="search" placeholder="maria@"></label>
    <label>De<input name="from" type="date"></label>
    <label>Até<input name="to" type="date"></label>
    <label>Origem<select name="source"><option value="">Todas</option></select></label>
    <label>Campanha (utm_campaign)<select name="utm_campaign"><option value="">Todas</option></select></label>
    <button type="submit">Filtrar</button>
    <button type="button" class="ghost" id="clear">Limpar</button>
    <a class="btn ghost" id="csv" href="/api/admin/leads.csv">Baixar CSV</a>
  </form>
  <div class="wrap"><table><thead><tr>
    <th>Data (Londres)</th><th>E-mail</th><th>País</th><th>Origem</th><th>Página</th>
    <th>utm_source</th><th>utm_campaign</th><th>utm_content</th><th>utm_medium</th>
  </tr></thead><tbody id="rows"><tr><td colspan="9" class="empty">Carregando…</td></tr></tbody></table></div>
  <div class="pager"><span id="range"></span><button class="ghost" id="prev" type="button">Anterior</button><button class="ghost" id="next" type="button">Próxima</button></div>

  <details class="imp"><summary>Importar cadastros antigos (CSV do WordPress / Elementor)</summary>
    <p>No WordPress: <b>Elementor → Submissions</b>, filtre o formulário "Resete-Metabolico" e clique em <b>Export</b>. Envie o arquivo aqui. Cadastros repetidos (mesmo e-mail e mesma data) são ignorados, então pode importar mais de uma vez.</p>
    <input type="file" id="file" accept=".csv,text/csv"> <button type="button" id="imp">Importar</button><span id="msg"></span>
  </details>
</main>
<script>
(function(){
  var f=document.getElementById('f'), tbody=document.getElementById('rows'), off=0, LIM=200, total=0;
  var fmt=new Intl.DateTimeFormat('pt-BR',{timeZone:'Europe/London',dateStyle:'short',timeStyle:'short'});
  function esc(s){return s==null?'':String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function qs(){var p=new URLSearchParams(new FormData(f));[...p.keys()].forEach(function(k){if(!p.get(k))p.delete(k)});return p}
  function fill(sel,list){var s=f.elements[sel],cur=s.value;s.length=1;list.forEach(function(o){if(o.v==null)return;var e=new Option(o.v+' ('+o.n+')',o.v);s.add(e)});s.value=cur}
  function load(){
    var p=qs(); document.getElementById('csv').href='/api/admin/leads.csv?'+p; p.set('offset',off);
    fetch('/api/admin/leads?'+p,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw r.status;return r.json()}).then(function(d){
      total=d.total; document.getElementById('s-total').textContent=d.total.toLocaleString('pt-BR');
      document.getElementById('s-unique').textContent=d.unique.toLocaleString('pt-BR');
      fill('source',d.sources); fill('utm_campaign',d.campaigns);
      tbody.innerHTML=d.rows.length?d.rows.map(function(r){
        var t=r.received_at&&r.received_at.indexOf('1970')!==0?fmt.format(new Date(r.received_at)):'';
        return '<tr><td class="num">'+t+'</td><td>'+esc(r.email)+'</td><td>'+esc(r.country)+'</td><td>'+esc(r.source)+'</td><td>'+esc(r.page)+'</td><td>'+esc(r.utm_source)+'</td><td>'+esc(r.utm_campaign)+'</td><td>'+esc(r.utm_content)+'</td><td>'+esc(r.utm_medium)+'</td></tr>'}).join(''):'<tr><td colspan="9" class="empty">Nenhum cadastro com esse filtro.</td></tr>';
      document.getElementById('range').textContent=d.total?(off+1)+'–'+Math.min(off+LIM,d.total)+' de '+d.total:'';
      document.getElementById('prev').disabled=off===0; document.getElementById('next').disabled=off+LIM>=d.total;
    }).catch(function(e){tbody.innerHTML='<tr><td colspan="9" class="empty">Não foi possível carregar ('+esc(e)+'). Recarregue a página.</td></tr>'});
  }
  f.addEventListener('submit',function(e){e.preventDefault();off=0;load()});
  document.getElementById('clear').onclick=function(){f.reset();off=0;load()};
  document.getElementById('prev').onclick=function(){off=Math.max(0,off-LIM);load()};
  document.getElementById('next').onclick=function(){off+=LIM;load()};
  document.getElementById('imp').onclick=function(){
    var file=document.getElementById('file').files[0], m=document.getElementById('msg'); if(!file){m.textContent='Escolha o arquivo CSV.';return}
    m.textContent='Importando…';
    file.text().then(function(t){return fetch('/api/admin/import',{method:'POST',headers:{'content-type':'text/csv'},body:t,credentials:'same-origin'})})
      .then(function(r){return r.json()}).then(function(d){m.textContent=d.ok?('Pronto: '+d.added+' novos, '+d.duplicates+' já existiam, '+d.skipped+' linhas sem e-mail válido.'):('Erro: '+d.error);load()})
      .catch(function(){m.textContent='Erro ao importar.'});
  };
  load();
})();
</script></body></html>`;
}
