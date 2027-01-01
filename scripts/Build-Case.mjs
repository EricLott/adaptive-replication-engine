// Make a standalone teaching page from the same small extract used by are demo debt.
// The website recalculates the mean locally. It never calls a model or a server.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path,root),'utf8');
const csv=(await read('examples/debt/files/countries.csv')).trim().split(/\r?\n/);
if(csv.shift()!=='sheet_row,country,high_debt_years,mean_growth_pct'||csv.length!==20)throw Error('Wrong table');
const values=csv.map((line,i)=>{
  const match=/^(\d+),([A-Za-z ]+),(\d+),(-?\d+(\.\d+)?)?$/.exec(line);
  if(!match||Number(match[1])!==30+i||Boolean(+match[3])!==Boolean(match[4]))throw Error('Unexpected source row '+(30+i));
  return [+match[1],match[2],+match[3],match[4]?Number(match[4]):null];
});
const mean=end=>{const group=values.filter(([r,,,n])=>r<=end&&n!==null);return group.reduce((s,row)=>s+row[3],0)/group.length};
if(mean(44).toFixed(4)!=='-0.0222'||mean(46)!==mean(44)||mean(47)!==mean(49)||mean(49).toFixed(4)!=='0.3014')throw Error('Unexpected endpoint results');
const logo=Buffer.from(await read('branding/adaptive.svg')).toString('base64');
const rows = values.map(([id,name,years,n])=>'<tr data-row="'+id+'"><td>'+id+'</td><th scope="row">'+name+'</th><td>'+years+'</td><td class="value">'+(n===null?'n.a.':(n<0?'−':'+')+Math.abs(n).toFixed(4)+'%')+'</td></tr>').join('');
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
<title>Five missing rows · Adaptive Replication Engine</title>
<style>
:root{--ink:#12233f;--sub:#465b78;--line:#d7dfeb;--blue:#2246c8;--pale:#edf2ff;--green:#006749;--rust:#a33823;font-family:"Segoe UI Variable Text","Segoe UI",Arial,sans-serif;color:var(--ink);background:#f7f9fd;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}body,h1,h2,h3,p,figure,dl,dd{margin:0}body{padding:0 clamp(22px,5vw,86px) 35px}header,main,footer{max-width:1190px;margin:auto}
a{color:#1e40ac;text-underline-offset:3px;overflow-wrap:anywhere}a:hover{color:#102771}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
header{border-bottom:1px solid var(--line);padding:23px 0}
header a{font-weight:600;font-size:15px}.brand{display:flex;align-items:center;gap:12px;font-size:19px;letter-spacing:-.55px;font-weight:650}.brand img{height:29px;width:29px}
.hero{display:grid;grid-template-columns:1fr minmax(396px,.88fr);gap:clamp(40px,6vw,90px);align-items:center;margin:40px 0 46px}
.story{min-width:0}.tag{font-size:12px;letter-spacing:1.35px;font-weight:700;color:var(--blue);text-transform:uppercase}
h1{font-size:clamp(41px,4.55vw,67px);line-height:1.04;letter-spacing:-.052em;font-weight:650;margin:17px 0 18px;text-wrap:balance}
.lead{font-size:clamp(16px,1.42vw,20px);line-height:1.49;color:#394e6b;max-width:48ch}
.calculation{margin-top:27px;border-top:1px solid var(--line);padding-top:23px}
.caption{font-size:15px;color:var(--sub);font-weight:550}.readout{display:flex;align-items:baseline;gap:15px;flex-wrap:wrap;margin:5px 0 2px}
#mean{font-size:clamp(47px,4.35vw,64px);font-weight:650;letter-spacing:-.045em;line-height:1.08;color:var(--rust)}
.restored #mean{color:var(--green)}#direction{font-size:16px;font-weight:600}
#counts{color:var(--sub);font-size:15px;margin-top:7px}
#why{font-size:16px;line-height:1.48;max-width:52ch;margin:18px 0;min-height:3em}
.controls{display:flex;align-items:center;flex-wrap:wrap;gap:10px 19px}
button{background:var(--blue);color:white;border:none;border-radius:7px;padding:12px 20px;font:600 16px/1.35 "Segoe UI",sans-serif;cursor:pointer}
button:hover{background:#1835a2}button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #3359dd;outline-offset:4px}
button.secondary{background:transparent;color:var(--blue);padding:10px 3px}button.secondary:hover{text-decoration:underline;text-underline-offset:4px}
#step{margin-top:18px}.endpoints{display:flex;align-items:center;justify-content:space-between;gap:15px;font-size:14px;color:var(--sub);font-weight:600}
#row{width:100%;margin:5px 0 0;accent-color:var(--blue);cursor:pointer;height:23px}
.sheet{background:#fff;border:1px solid #cdd7e8;border-radius:13px;overflow:hidden;box-shadow:0 14px 52px #14327d0e}
.fx{display:flex;align-items:center;gap:16px;padding:15px 18px;background:#fff}
.fx>span{color:var(--sub);border-right:1px solid var(--line);padding-right:16px;font-weight:600}
code{font-family:Consolas,ui-monospace,monospace;overflow-wrap:anywhere}
.fx code{font-size:17px;color:var(--blue);font-weight:600}
table{border-spacing:0;border-collapse:separate;width:100%;font-size:14px;line-height:1.22}
th,td{text-align:right;padding:4px 15px;height:25px;border-bottom:1px solid #e9edf4;vertical-align:middle}
th{font-weight:500}thead th{font-weight:600;color:#364b6c;font-size:13px;background:#edf1f8;border-block:1px solid var(--line);padding-block:9px}
tr>:first-child{width:10%;text-align:center;color:#5a6c85;background:#f6f8fc;border-right:1px solid #e8ecf4}
tr>:nth-child(2){text-align:left}tr>:nth-child(3){color:#536583}tr>:last-child{width:32%}
td.value{font-weight:550}td.na{font-weight:400;color:#526484}
.inside .value{background:#eff4ff;border-inline:2px solid #3053dc;padding-inline:13px}
tbody tr:first-child .value{box-shadow:inset 0 2px #3053dc}
.endpoint .value{box-shadow:inset 0 -2px #3053dc}
tr[data-row="47"]>*{background:#fff0e7;color:var(--rust);font-weight:700}
.restored tr[data-row="47"]>*{background:#def7ea;color:var(--green)}
figcaption{font-size:13px;color:var(--sub);padding:12px 16px;line-height:1.45}
.context{border-top:1px solid var(--line);padding:33px 0;display:grid;grid-template-columns:1fr 1fr;gap:clamp(30px,6vw,88px)}
h2{font-size:clamp(24px,2.2vw,31px);letter-spacing:-.04em;line-height:1.2;margin-bottom:15px}.context p,.context li{font-size:16px;line-height:1.57;color:#3c506e}.context p+p,.context ol+p{margin-top:15px}ol{padding-left:22px;margin:0}li{padding-left:6px}li+li{margin-top:10px}li::marker{font-weight:600;color:var(--blue)}
.context code{color:#203f97;font-size:.94em;user-select:all}
footer{padding-top:19px;border-top:1px solid var(--line);color:var(--sub);font-size:14px;line-height:1.5}
@media(max-width:980px){body{padding-inline:3vw}.hero{gap:30px;grid-template-columns:1fr minmax(355px,.94fr)}th,td{padding-inline:10px}.inside .value{padding-inline:8px}.brand{font-size:17px}}
@media(max-width:790px){body{padding-inline:clamp(17px,5vw,38px)}.hero,.context{grid-template-columns:1fr;gap:29px}.hero{margin:29px auto}.lead,#why{max-width:none}h1{font-size:clamp(37px,7vw,55px)}header{padding:17px 0}header a{font-size:14px}.brand{gap:8px;font-size:16px}.brand img{width:25px;height:25px}#why{min-height:0}table{font-size:13px}thead th{font-size:12px}.fx code{font-size:15px}.context{padding-top:28px}}
@media(max-width:420px){th,td{padding-inline:7px}.inside .value{padding-inline:5px}.controls{gap:8px}.controls button{font-size:15px}.tag{font-size:11px}.brand{font-size:16px}.fx{padding:12px 14px;gap:12px}}
@media print{@page{size:A4 landscape;margin:12mm}body{background:white;padding:0;print-color-adjust:exact}.hero{grid-template-columns:1fr 1fr;gap:35px;margin:15px 0}.controls,#step,header a{display:none}header{padding:0 0 12px}h1{font-size:38px}#mean{font-size:42px}.lead,#why{font-size:15px}td,th{height:auto;padding:3px 8px}table{font-size:12px}thead th{padding-block:6px}.sheet{box-shadow:none}.context{break-before:page;display:block}.context article+article{margin-top:24px}}
</style>
</head>
<body>
<header>
<div class="brand"><img width="29" height="29" src="data:image/svg+xml;base64,${logo}" alt="">Adaptive Replication Engine</div>
<a href="#verify">Check the source formulas ↓</a>
</header>
<main>
<section class="hero" aria-labelledby="title">
  <div class="story">
    <div class="tag">2013 correction workbook &nbsp; / &nbsp; 1946–2009 data</div>
    <h1 id="title">The average that skipped Belgium</h1>
    <p class="lead">Senator Kent Conrad cited a debt study in a 2011 US budget debate. In 2013, three researchers showed that a formula stopped five rows early.</p>
    <div class="calculation">
      <div class="caption">Mean real GDP growth in the high-debt group (over 90% of GDP)</div>
      <div aria-live="polite" aria-atomic="true">
        <div class="readout"><strong id="mean">−0.0222%</strong><span id="direction">Short range</span></div>
        <p id="counts">7 country averages · 71 country-years</p>
        <p id="why">The formula ends at row 44. Five rows fall outside it. Only Belgium, in row 47, has a number in the growth column.</p>
      </div>
      <div class="controls">
        <button type="button" id="toggle">Include all 20 rows</button>
        <button type="button" class="secondary" id="edge">Test row 47</button>
      </div>
      <div id="step">
        <div class="endpoints"><label for="row">Last row in the formula</label><span id="endpoint">44 of 49</span></div>
        <input type="range" id="row" min="44" max="49" value="44" step="1" aria-valuetext="Row 44">
      </div>
      <noscript>Use the formula checks below to compare both results. Enable JavaScript for the slider.</noscript>
    </div>
  </div>
  <figure class="sheet">
    <div class="fx"><span>L51</span><code id="fx">=AVERAGE(L30:L44)</code></div>
    <table aria-label="Twenty country rows from the correction workbook" aria-describedby="explain">
      <thead><tr><th scope="col">Row</th><th scope="col">B · Country</th><th scope="col">H · Years</th><th scope="col">L · Growth</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <figcaption id="explain">The blue outline marks the range. Excel skips cells marked “n.a.” and gives each number equal weight. Growth is shown to four decimal places.</figcaption>
  </figure>
</section>
<section class="context" id="verify">
  <article><h2>Check it in Excel</h2>
    <ol>
      <li>Open the <a href="https://web.archive.org/web/20181126010623id_/http://www.carmenreinhart.com/user_uploads/data/41_data.xlsx">authors’ archived workbook</a> from <a href="https://carmenreinhart.com/debt-and-growth/">their correction page</a>. Find <code>Summary_with_coding_error</code>.</li>
      <li>Look at <strong>L51</strong>. In a copy of the sheet, calculate <code>=AVERAGE(L30:L44)</code> and <code>=AVERAGE(L30:L49)</code>. Display at least four decimal places.</li>
      <li>Compare <strong>−0.0222%</strong> with <strong>+0.3014%</strong>. Row 47 adds Belgium’s mean of +2.5668% across 25 years. Check <code>Summary_Corrected!L51</code> for the longer formula.</li>
    </ol>
    <p>In Adaptive, run <code>are demo debt</code>. It checks the same extract in Python and saves both attempts. This page calculates the values locally from the country means.</p>
  </article>
  <article><h2>Why a match can mislead</h2>
    <p>Running the same formula twice repeats the same omission. Adaptive lets a reviewer change one input on a copy and keep the evidence from both runs.</p>
    <p>The <a href="https://rogoff.scholars.harvard.edu/publications/growth-time-debt">2010 paper</a> reported −0.1%. The <a href="https://carmenreinhart.com/wp-content/uploads/2020/02/36_data.pdf#page=8">authors’ 2013 correction</a> separates a cell cleanup from the range change. This demo starts after that cleanup, at a value that rounds to 0.0%.</p>
    <p>The <a href="https://peri.umass.edu/wp-content/uploads/joomla/images/WP322.pdf#page=8">independent replication</a> also changed the years and the weights. Those changes contributed to its 2.2% estimate. The <a href="https://www.govinfo.gov/content/pkg/CREC-2011-07-11/pdf/CREC-2011-07-11-senate.pdf#page=2">Senate record</a> documents a debate. It cannot show that the error caused a policy decision.</p>
  </article>
</section>
</main>
<footer><span>Reinhart &amp; Rogoff · 2013 correction workbook · Rows 30–49</span><a href="#title">Back to the calculation ↑</a></footer>
<script>
"use strict";
const data=${JSON.stringify(values)};
const element=id=>document.getElementById(id);
const row=element("row");
const table=[...document.querySelectorAll("tbody tr")];
function stats(end){
  const means=data.filter(x=>x[0]<=end&&x[3]!==null);
  return {mean:means.reduce((v,x)=>v+x[3],0)/means.length,count:means.length,years:means.reduce((v,x)=>v+x[2],0)};
}
const start=stats(44);
function display(value){
  row.value=String(value);
  const end=Number(row.value);
  const current=stats(end), full=end===49, added=end>=47;
  document.body.classList.toggle("restored",added);
  element("mean").textContent=(current.mean<0?"−":"+")+Math.abs(current.mean).toFixed(4)+"%";
  element("direction").textContent=full?"Full range":end===44?"Short range":"Through row "+end;
  element("fx").textContent="=AVERAGE(L30:L"+end+")";
  element("endpoint").textContent=end+" of 49";
  row.setAttribute("aria-valuetext","Row "+end);
  element("counts").textContent=current.count+" country averages · "+current.years+" country-years";
  element("toggle").textContent=full?"Return to row 44":"Include all 20 rows";
  element("edge").textContent=added?"Stop at row 46":"Test row 47";
  element("why").textContent=added
    ?"Belgium changes the sign. Including its 25 years as one country mean raises the average by "+(current.mean-start.mean).toFixed(4)+" percentage points."
    :end===44?"The formula ends at row 44. Five rows fall outside it. Only Belgium, in row 47, has a number in the growth column."
    :end===45?"Denmark has no qualifying value in this column. The average stays the same. Try adding the next two rows."
    :"Denmark and Canada add no numbers. The average is still negative. Move the endpoint down one more row.";
  for(const [index,tr] of table.entries()){
    const id=data[index][0],num=data[index][3];
    tr.classList.toggle("inside",id<=end);
    tr.classList.toggle("endpoint",id===end);
    const cell=tr.lastElementChild;
    cell.classList.toggle("na",num===null);
    cell.setAttribute("aria-label",cell.textContent+" · "+(id>end?"Outside the range":num===null?"Ignored text":"Included in the average"));
  }
}
row.addEventListener("input",()=>display(row.value));
element("toggle").addEventListener("click",()=>display(Number(row.value)===49?44:49));
element("edge").addEventListener("click",()=>display(Number(row.value)>=47?46:47));
display(44);
</script></body></html>`;
const path=resolve(process.argv[2]||"Five-Missing-Rows.html");
if(!path.endsWith(".html"))throw Error("Choose an HTML destination");
await writeFile(path,page,{flag:'wx'});
console.log(path);
