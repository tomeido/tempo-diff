'use strict';
const $ = id => document.getElementById(id);
const esc = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const pct = n => n > 0 && n < 0.0001 ? '<0.01%' : +(n*100).toFixed(2)+'%';
const num = n => BigInt(n).toLocaleString('en-US');
const delta = n => Math.abs(n)<1e-10 ? '0' : (n > 0 ? '+' : '−') + (Math.abs(n)<0.01 ? '<0.01' : +Math.abs(n).toFixed(2));
const ref = 'https://github.com/entrius/gittensor';
const link = (url,label) => `<a href="${url}" rel="noopener" target="_blank">${esc(label)} ↗</a>`;
const data = {registry:TempoExamples.registry,graph:TempoExamples.graph};
const origins = {registry:'Historical replay',graph:'Synthetic example'};
const colors = ['#358569','#ba9cda','#f58b62','#ced9d5'];
let mode = 'registry', report, limit, currentStep = -1, pending = 0;

function notice(text = '', error = false) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
  $('notice').classList.toggle('error', error);
}

function engine(key, pair) {
  return (key === 'graph' ? TempoGraph : TempoRegistry).compare(...pair);
}

// Each band spans the same category across two stacked distributions.
function bands(entries) {
  let a = 0, b = 0;
  const paths = entries.map(([,left,right], i) => {
    const y0=a*100, y1=b*100;
    a+=left; b+=right;
    return `<path fill="${colors[i]}" d="M0,${y0} H36 C320,${y0} 280,${y1} 564,${y1} H600 V${b*100} H564 C280,${b*100} 320,${a*100} 36,${a*100} H0Z"/>`;
  });
  return `<div class="boundary"><span>Before</span><span>After</span></div>
    <svg class="chart" aria-hidden="true" viewBox="0 0 600 100" preserveAspectRatio="none">${paths.join('')}</svg>
    <div class="keyline head"><span>Category</span><span>Before</span><span>After</span><span>Δ pp</span></div>` +
    entries.map(([name,a,b],i)=>`<div class="keyline"><span><i class="swatch" style="background:${colors[i]}"></i>${name}</span><span>${esc(pct(a))}</span><span>${esc(pct(b))}</span><span>${esc(delta((b-a)*100))}</span></div>`).join('');
}

function registryView(r) {
  const {before:a,after:b}=r;
  const noShare = !b.contributor;
  const entries = [['Contributors','contributor'],['Maintainers','maintainer'],['Compute','compute'],['Unallocated','unallocated']]
    .map(([label,key])=>[label,a[key],b[key]]);
  const text = !b.count && !b.compute ? 'The repository list is empty and compute has no share. This configuration routes the entire miner pool to recycling.' :
    noShare ? 'No share is assigned to open source contributors in the second snapshot. Check eligibility before registering.' :
    'Review the repository rules below. Eligibility, scoring and redistribution determine what each contributor can receive.';
  $('overview').innerHTML = `<div class="verdict">
    <div class="caps">Contributor share · After</div><div class="big">${esc(pct(b.contributor))}</div>
    <div class="change">${esc(delta((b.contributor-a.contributor)*100))} pp from ${esc(pct(a.contributor))}</div>
    <h2>${noShare?'No contributor allocation':'Contributor pool configured'}</h2>
    <p>${text}</p></div>
    <div class="detail"><div class="ledger-head"><h2>Miner pool allocation</h2><span class="subtle">Full maintainer cuts assumed</span></div>
    ${bands(entries)}</div>`;
  const refs = data.registry.map(({revision},i) => typeof revision==='string' && /^[0-9a-f]{40}$/i.test(revision)
    ? link(`${ref}/tree/${revision}`,revision.slice(0,7)) : (i?'After':'Before')).join(' → ');
  $('sources').innerHTML = `<span>Configured shares before scoring. Eligible maintainers can affect the split.</span>
    <span class="actions">${refs} ${data.registry===TempoExamples.registry?link(ref+'/pull/1839','PR #1839'):''}</span>`;
  $('tableTitle').textContent = `Repositories · ${a.count} → ${b.count}`;
  $('headers').innerHTML = '<tr><th>Repository & rules</th><th>Status</th><th>Contributor before</th><th>After</th><th>Δ pp</th></tr>';
  $('howText').textContent = 'From the project folder, capture the public main branch at a pinned revision. The check exits with code 2 when the contributor allocation is zero.';
  $('commands').textContent = 'node cli.js capture main > latest.json\nnode cli.js registry examples/registry-before.json latest.json --check';
}

function graphView(r) {
  const {before:a,after:b}=r;
  const split = s => s.total==='0' ? [0,0,1] : [s.topShare,1-s.topShare,0];
  const [x,y]=[split(a),split(b)];
  const entries = [['Largest UID',x[0],y[0]],['Other UIDs',x[1],y[1]]];
  if(x[2] || y[2]) entries.push(['No emission',x[2],y[2]]);
  $('overview').innerHTML = `<div class="verdict">
    <div class="caps">Reused UIDs</div><div class="big">${r.reused}</div>
    <div class="change">+${r.joined} joined · ${r.departed} left · ${r.moved} moved</div>
    <h2>${b.positive===0?'No positive emissions':r.reused?'Slot ownership changed':'Shared slots kept their hotkeys'}</h2>
    <p>${b.positive} of ${b.count} UIDs have a positive emission value. Compare by hotkey to avoid attributing a previous occupant’s activity to a new one.</p></div>
    <div class="detail"><div class="ledger-head"><h2>Emission concentration</h2><span class="subtle">SN${r.netuid} · ${num(a.block)} → ${num(b.block)}</span></div>
    ${bands(entries)}
    <div class="subtle">Positive UIDs &nbsp; ${a.positive} / ${a.count} → ${b.positive} / ${b.count}<br>Total in base units &nbsp; ${num(a.total)} → ${num(b.total)}</div></div>`;
  $('sources').innerHTML = `<span>Combined validator and miner signal. These snapshots cannot establish actual payments.</span>${link('https://www.bittensor.com/docs/query/metagraph','btcli reference')}`;
  $('tableTitle').textContent = 'Hotkey changes';
  $('headers').innerHTML = '<tr><th>Hotkey</th><th>Status</th><th>UID path</th><th>Before · units</th><th>After · units</th></tr>';
  $('howText').textContent = 'Collect two snapshots of the same subnet on the same network at different blocks. Run the second query later. Only the btcli queries contact the chain.';
  $('commands').textContent = `btcli query metagraph --netuid ${r.netuid} --network finney --json > before.json\n# Wait for the next epoch before capturing the second file.\nbtcli query metagraph --netuid ${r.netuid} --network finney --json > after.json\nnode cli.js graph before.json after.json --json`;
}

function repoRow(row) {
  const rules = (snapshot, label) => {
    if (!snapshot) return '';
    const {labelRequired,labels,minMerged,minCredibility,issueShare,maintainer} = snapshot;
    return `<p><strong>${label}</strong> · ${minMerged} merged PRs minimum · ${esc(pct(minCredibility))} minimum credibility · ${esc(pct(issueShare))} of the scoring pool for issues · ${esc(pct(maintainer))} of all miner emissions set aside for eligible maintainers.<br>${labelRequired?'Label required':'Positive default label multiplier'}${labels.length?' · Positive patterns include '+esc(labels.join(', ')):''}</p>`;
  };
  const value = x => x?esc(pct(x.contributor)):'—';
  return `<td><details><summary>${esc(row.name)}</summary>${rules(row.before,'Before')}${rules(row.after,'After')}</details></td>
    <td><span class="status ${row.status}">${row.status}</span></td>
    <td>${value(row.before)}</td><td>${value(row.after)}</td>
    <td>${esc(delta(((row.after?.contributor??0)-(row.before?.contributor??0))*100))}</td>`;
}

function hotkeyRow(row) {
  const address = row.hotkey.length>24?row.hotkey.slice(0,11)+'…'+row.hotkey.slice(-7):row.hotkey;
  const key = address===row.hotkey ? esc(address) : `<details><summary>${esc(address)}</summary><p>${esc(row.hotkey)}</p></details>`;
  return `<td>${key}</td><td><span class="status ${row.status}">${row.status}</span></td>
    <td>${row.prevUid??'—'} → ${row.uid??'—'}</td>
    <td>${row.before===null?'—':num(row.before)}</td><td>${row.after===null?'—':num(row.after)}</td>`;
}

function table() {
  const status=$('filter').value, query=$('search').value.trim().toLowerCase();
  const found=report.rows.filter(r=>(!status||r.status===status) && (r.name??r.hotkey).toLowerCase().includes(query));
  $('rows').innerHTML=found.slice(0,limit).map(r=>`<tr>${mode==='registry'?repoRow(r):hotkeyRow(r)}</tr>`).join('') ||
    '<tr><td colspan="5">No matching rows.</td></tr>';
  $('more').hidden=found.length<=limit;
  $('matches').textContent=`${Math.min(found.length,limit)} of ${found.length} rows`;
}

function render() {
  pending++;
  notice();
  const isReg=mode==='registry';
  report=engine(mode,data[mode]);
  $('policy').setAttribute('aria-pressed',isReg);
  $('graph').setAttribute('aria-pressed',!isReg);
  $('kicker').textContent = `${isReg?'SN74 / Gittensor':'btcli / SN'+report.netuid} · ${origins[mode]}`;
  $('title').textContent = isReg?'Reward allocation':'Metagraph comparison';
  $('live').hidden=!isReg;
  $('live').disabled=false;
  $('live').textContent='Check GitHub ↗';
  $('example').hidden=data[mode]===TempoExamples[mode];
  $('search').value='';
  $('search').placeholder=isReg?'Find a repository':'Find a hotkey';
  $('filter').innerHTML='<option value="">All statuses</option>'+[...new Set(report.rows.map(r=>r.status))].map(s=>`<option value="${s}">${s[0].toUpperCase()+s.slice(1)}</option>`).join('');
  if(isReg) registryView(report); else graphView(report);
  limit=50;
  table();
}

function stopTour(){
  currentStep=-1;
  $('tour').hidden=true;
  delete document.body.dataset.step;
}
function reset() {
  data[mode]=TempoExamples[mode];
  origins[mode]=mode==='registry'?'Historical replay':'Synthetic example';
  render();
}
const steps=[
  ['Read the policy before paying a fee','Replay Gittensor PR #1839. Three repositories disappear from the registry. The contributor share falls to zero even though the open source pool itself grows to 100%.'],
  ['Inspect the rules behind a change','Open a repository to see its earlier eligibility and label requirements. The two commit links lead to both exact revisions.'],
  ['Follow a hotkey across blocks','This synthetic example reuses four slots. Two hotkeys swap UIDs and two are replaced. The filtered rows show the swap. Notice how the emission values follow each hotkey.'],
  ['Try the same check on your data','Choose Import pair to load two btcli JSON files locally, or switch to SN74 policy and use Check GitHub to read the latest public configuration. Download report exports the complete comparison.']
];
function walkthrough(i) {
  if(i>=steps.length){stopTour();return;}
  currentStep=i;
  document.body.dataset.step=String(i+1);
  mode=i<2?'registry':'graph';
  reset();
  $('tour').hidden=false;
  $('step').textContent=`Walkthrough / ${i+1} of ${steps.length}`;
  $('tipTitle').textContent=steps[i][0];
  $('tip').textContent=steps[i][1];
  $('back').hidden=i===0;
  $('next').textContent=i===steps.length-1?'Finish':'Next →';
  if(i===1) $('rows').querySelector('details').open=true;
  if(i===2){$('filter').value='moved';table();}
  window.scrollTo(0,0);
}

function download(name, object) {
  const anchor=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(object,null,2)+'\n'],{type:'application/json'}));
  anchor.href=url; anchor.download=name;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function read(file) {
  if(file.size>16*1024*1024) throw Error('Each file must be 16 MiB or smaller.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':'utf-8';
  try {return JSON.parse(new TextDecoder(encoding,{fatal:true}).decode(bytes));}
  catch {throw Error(`${file.name} must contain valid UTF-8 or UTF-16LE JSON.`);}
}

$('load').onclick=()=>{
  stopTour();
  $('invalid').hidden=true;
  $('importForm').reset();
  $('importTitle').textContent=mode==='graph'?'Import btcli snapshots':'Import SN74 snapshots';
  $('instructions').textContent=mode==='graph'?'Use two btcli query metagraph --json outputs from the same network and subnet, ordered by block.':'Use two node cli.js capture outputs. Each snapshot needs ossShare and repositories.';
  $('dialog').showModal();
};
$('cancel').onclick=()=>$('dialog').close();
$('sample').onclick=()=>download(`${mode}-before.json`,TempoExamples[mode][0]);
$('sample2').onclick=()=>download(`${mode}-after.json`,TempoExamples[mode][1]);
$('importForm').onsubmit=async event=>{
  event.preventDefault();
  $('compare').disabled=true;
  try {
    const pair=await Promise.all([read($('first').files[0]),read($('second').files[0])]);
    if(!$('dialog').open)return;
    engine(mode,pair);
    data[mode]=pair;
    origins[mode]='Local files';
    render();
    $('dialog').close();
  }catch(error){
    $('invalid').textContent=error.message;
    $('invalid').hidden=false;
  }finally{$('compare').disabled=false;}
};
$('live').onclick=async()=>{
  stopTour();
  const job=++pending;
  const now=new Date();
  $('live').disabled=true;
  $('live').textContent='Checking…';
  notice('Reading the public main branch of entrius/gittensor. No local files are sent.');
  try {
    const latest=await TempoCapture.capture('main');
    if(job!==pending)return;
    data.registry=[data.registry[0],latest];
    origins.registry='GitHub main · '+now.toISOString().slice(0,16).replace('T',' ')+' UTC';
    render();
    notice('Compared the first snapshot with GitHub main at '+latest.revision.slice(0,7)+'. A source check cannot verify which release validators run.');
  }catch(error){
    if(job!==pending)return;
    $('live').disabled=false;
    $('live').textContent='Retry GitHub ↗';
    notice('Could not refresh GitHub. The displayed comparison is unchanged. '+error.message,true);
  }
};
$('export').onclick=()=>download(`tempo-${mode}-report.json`,{
  format:'tempo-diff/1',mode,source:origins[mode],
  revisions:mode==='registry'?data.registry.map(x=>typeof x.revision==='string' && /^[0-9a-f]{40}$/i.test(x.revision)?x.revision:null):undefined,
  comparison:report
});
$('policy').onclick=()=>{stopTour();mode='registry';render()};
$('graph').onclick=()=>{stopTour();mode='graph';render()};
$('guide').onclick=()=>walkthrough(0);
$('exit').onclick=stopTour;
$('next').onclick=()=>walkthrough(currentStep+1);
$('back').onclick=()=>walkthrough(currentStep-1);
$('more').onclick=()=>{limit+=50;table()};
$('search').oninput=$('filter').onchange=()=>{limit=50;table()};
$('example').onclick=()=>{stopTour();reset()};
if(new URLSearchParams(location.search).get('tour')==='1')walkthrough(0);
else render();
