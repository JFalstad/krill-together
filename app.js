'use strict';
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const colors=['#a1c4d2','#7eb1b8','#76d5c9','#a3e8a8','#c3a8ff','#ffd786'];let state=null,token='',code='',screenKey='',busy=false,polling=false,deadline=0,revision=0,session=null;const inviteCode=new URLSearchParams(location.search).get('room')||'';
try{session=JSON.parse(sessionStorage.getItem('krill-room')||'null')}catch(e){}
const SEEN_KEY='krill-seen-prompts-v1';
function readSeenPrompts(){try{const value=JSON.parse(localStorage.getItem(SEEN_KEY)||'[]');return Array.isArray(value)?value.filter(x=>typeof x==='string'&&/^[a-f0-9]{12}$/.test(x)).slice(-400):[]}catch(e){return []}}
function rememberPrompt(id){if(!id)return;try{const old=readSeenPrompts().filter(x=>x!==id);old.push(id);localStorage.setItem(SEEN_KEY,JSON.stringify(old.slice(-400)))}catch(e){}}
function error(msg){$('error').textContent=msg||'';if(msg)setTimeout(()=>{if($('error').textContent===msg)$('error').textContent=''},5000)}
async function api(action,extra={},quiet=false){if(!quiet&&busy)return;if(!quiet)busy=true;const rev=++revision;try{const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,code,token,...extra})});const data=await res.json();if(rev!==revision)return;if(!res.ok)throw Error(data.error||'Request failed');token=data.token;code=data.state.code;state=data.state;rememberPrompt(state.promptId);deadline=performance.now()+state.remaining*1000;sessionStorage.setItem('krill-room',JSON.stringify({code,token}));render();$('status').textContent='● CONNECTED';if(!quiet)error('');return true}catch(e){if(rev!==revision)return;if(!quiet)error(e.message);else{$('status').textContent='RECONNECTING…';if(e.message.includes('Room not found')||e.message.includes('Join the room')){leave();error(e.message)}}return false}finally{if(!quiet)busy=false}}
function home(){cancelAnswerLookups();resetDiveWorld();$('rounddots').innerHTML='';screenKey='';$('crew').hidden=true;$('leave').hidden=true;$('status').textContent='FREE · UNLIMITED';$('depth').textContent='0m';$('round').textContent='1 OF 7';$('maxdepth').textContent='7,000m';$('score').textContent='0';$('depthfill').style.height='0%';$('marker').style.top='0%';$('screen').innerHTML=`<div class="eyebrow">THE UNLIMITED DIVE</div><h1 class="wordmark">K R I L L</h1><div class="subtitle">T O G E T H E R</div><p class="intro">One team. Customizable dives. Think of something rare and sink deeper into the unknown.</p><div class="mode"><label for="playername">YOUR NAME</label><input id="playername" maxlength="24" placeholder="Diver name" autocomplete="nickname"><button class="primary" id="create">▼ CREATE A DIVE ▼</button><div class="joinrow"><input id="joincode" placeholder="ROOM CODE" maxlength="6" value="${esc(inviteCode.toUpperCase().slice(0,6))}"><button id="join">JOIN</button></div></div><p class="small">7 prompts · 60 seconds each by default · customizable · unlimited games</p>`;$('create').onclick=()=>api('create',{name:$('playername').value});$('join').onclick=()=>api('join',{name:$('playername').value,code:$('joincode').value,token:''});$('joincode').addEventListener('keydown',e=>{if(e.key==='Enter')$('join').click()});$('playername').addEventListener('keydown',e=>{if(e.key==='Enter')(inviteCode?$('join'):$('create')).click()})}
function leave(){revision++;state=null;token='';code='';sessionStorage.removeItem('krill-room');history.replaceState(null,'',location.pathname);home()}
$('leave').onclick=leave;
function render(){if(!state)return;const s=state,host=s.me===s.host;$('crew').hidden=false;$('leave').hidden=false;updateDiveWorld(s);$('round').textContent=(s.round+1)+' OF '+s.settings.roundCount;renderRoundDots(s);$('maxdepth').textContent=(s.settings.roundCount*1000).toLocaleString()+'m';
const key=[s.phase,s.round,s.host,s.history.length,s.settings.answerTime,s.settings.previewTime,s.settings.roundCount].join('|');if(key!==screenKey){screenKey=key;renderScreen(s,host)}renderCrew(s,host);updateClock()}
function settingsMenu(s,host){const v=s.settings;const options=(values,current,label)=>values.map(n=>`<option value="${n}" ${n===current?'selected':''}>${label(n)}</option>`).join('');if(!host)return `<p class="small">${v.answerTime?v.answerTime+'s':'Unlimited'} answer time · ${v.previewTime}s preview · ${v.roundCount} prompts</p>`;return `<div class="gamesettings"><div class="eyebrow">DIVE SETTINGS · HOST ONLY</div><label for="answerTime">ANSWER TIME</label><select id="answerTime">${options([25,45,60,90,120,0],v.answerTime,n=>n?n+' seconds':'Unlimited')}</select><label for="previewTime">QUESTION PREVIEW</label><select id="previewTime">${options([0,3,5,10],v.previewTime,n=>n?n+' seconds':'No preview')}</select><label for="roundCount">QUESTIONS PER GAME</label><select id="roundCount">${options([7,10,15,20],v.roundCount,n=>n+' questions')}</select><button id="saveSettings" class="outline" type="button">Save settings</button><p class="small">Changes apply to the next dive and sync to your crew.</p></div>`}
function readSettings(){return {answerTime:Number($('answerTime').value),previewTime:Number($('previewTime').value),roundCount:Number($('roundCount').value)}}
function renderScreen(s,host){let out='';if(s.phase==='lobby'){out=`<div class="eyebrow">WAITING AT THE SURFACE</div><h1 class="wordmark">K R I L L</h1><div class="subtitle">THE TEAM DIVE</div><p class="intro">Invite your crew using the room code. Everyone sees the same prompt and shares one score.</p><div class="mode"><div class="eyebrow">ROOM CODE</div><div class="resultscore" style="font-size:43px;letter-spacing:7px">${esc(s.code)}</div>${settingsMenu(s,host)}${host?'<button id="start" class="primary">▼ BEGIN DESCENT ▼</button>':'<p class="small">Waiting for the captain to begin…</p>'}</div><p class="small">${s.questionCount} original categories · no daily limit</p>`}
else if(s.phase==='preview'){out=`<div class="eyebrow">PROMPT ${s.round+1} / ${s.settings.roundCount}</div><h2 class="prompt">${esc(s.prompt)}</h2><div class="clock" id="clock">${Math.ceil(s.remaining)}</div><p class="small">Descending · the clock starts shortly</p>`}
else if(s.phase==='answer'){out=`<div class="eyebrow">PROMPT ${s.round+1} / ${s.settings.roundCount}</div><h2 class="prompt">${esc(s.prompt)}</h2><div class="clock" id="clock">${s.settings.answerTime?Math.ceil(s.remaining):"∞"}</div>${s.settings.answerTime?'<div class="timertrack"><div id="timerfill" style="width:100%"></div></div>':'<p class="small">Unlimited answer time</p>'}${host?'<form id="answerform" class="answerrow"><input id="answer" placeholder="Name one thing…" autocomplete="off" maxlength="100"><button>DIVE ▼</button></form><div id="answerMatches" class="answer-matches" role="status" aria-live="polite"></div><button id="skip" class="textbutton">Skip this prompt</button><p class="small">Choose a suggestion or enter your own final answer.</p>':'<div class="mode"><p>Suggest and vote in the crew panel.</p><p class="small">Your captain will submit the team answer.</p></div>'}`}
else if(s.phase==='result'){const r=s.result;out=`<div class="eyebrow">PROMPT ${s.round+1} / ${s.settings.roundCount} · RESULT</div><h2 class="prompt">${esc(r.answer||r.label)}</h2><div class="tiername" style="color:${colors[r.tier]||'#b1c3cc'}">${esc(r.label)}</div><div class="resultscore" style="color:${colors[r.tier]||'#e4f2f3'}">+${r.points}</div><p>↓ ${(r.points*10).toLocaleString()} metres</p>${host?`<button id="next" class="primary">${s.round===s.settings.roundCount-1?'VIEW RESULTS':'DESCEND'} ▼</button>`:'<p class="small">Waiting for the captain to continue…</p>'}`}
else if(s.phase==='end'){out=`<div class="eyebrow">DIVE COMPLETE</div><div class="resultscore">${(s.score*10).toLocaleString()}m</div><div class="tiername">${s.score} / ${s.settings.roundCount*100} points</div><div class="results">${s.history.map((r,i)=>`<div class="resultrow"><div>${i+1}. ${esc(r.prompt)}<small>${esc(r.answer||r.label)} · ${esc(r.label)}</small><small>Top-tier examples: ${esc(r.examples.join(', '))}</small></div><b style="color:${colors[r.tier]||'#b1c3cc'}">+${r.points}</b></div>`).join('')}</div>${settingsMenu(s,host)}${host?'<button id="start" class="primary">NEW GAME ∞</button>':'<p class="small">Waiting for the captain to start another dive.</p>'}`}
cancelAnswerLookups();$('screen').innerHTML=out;if($('saveSettings'))$('saveSettings').onclick=()=>api('settings',{settings:readSettings()});if($('start'))$('start').onclick=()=>api('start',{settings:readSettings(),seenPrompts:readSeenPrompts()});if($('next'))$('next').onclick=()=>api('next');if($('skip'))$('skip').onclick=()=>api('skip');if($('answerform')){$('answerform').onsubmit=e=>{e.preventDefault();submitWithMatch('answer','submit')};$('answer').oninput=()=>queueAnswerLookup('answer');$('answer').focus()}}
function renderCrew(s,host){$('code').textContent=s.code;const members=s.members.map(m=>`<div class="member"><i class="dot ${m.online?'':'off'}"></i><span>${esc(m.name)}${m.id===s.me?' (you)':''}</span><em>${m.id===s.host?'CAPTAIN':m.online?'':'OFFLINE'}</em></div>`).join('');if($('members').innerHTML!==members)$('members').innerHTML=members;$('suggestform').hidden=s.phase!=='answer';$('suggest').disabled=s.phase!=='answer';$('votehint').textContent=s.phase==='answer'?'Vote for one':'';$('crewmsg').textContent=s.phase==='answer'?(s.suggestions.length?'':'No suggestions yet. Be the first!'):'Suggestions and voting open during each answer window.';const takeover=s.members.find(m=>m.id===s.host);$('takeover').hidden=host||!!takeover?.online;$('takeover').onclick=()=>api('takeover');const html=s.phase==='answer'?s.suggestions.map((v,i)=>`<div class="suggestion"><div class="name">${esc(v.answer)}<small>${esc(v.author)}</small></div><button class="${s.myVote===v.id?'voted':''}" data-vote="${i}">▲ ${v.votes}</button>${host?`<button class="use" data-use="${i}">USE</button>`:''}</div>`).join(''):'';if($('suggestions').innerHTML!==html){$('suggestions').innerHTML=html;document.querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>api('vote',{id:s.suggestions[+b.dataset.vote].id}));document.querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>{if($('answer')){$('answer').value=s.suggestions[+b.dataset.use].answer;$('answer').focus()}})} }
$('suggestform').onsubmit=e=>{e.preventDefault();submitWithMatch('suggest','suggest')};
$('suggest').oninput=()=>queueAnswerLookup('suggest');
const lookupTimers={},lookupSeq={answer:0,suggest:0};
function cancelAnswerLookups(){for(const id of ['answer','suggest']){clearTimeout(lookupTimers[id]);lookupSeq[id]++;const el=$(id+'Matches');if(el)el.replaceChildren()}}
function showAnswerMatches(id,result,attempt=false){
    const box=$(id+'Matches'),input=$(id);if(!box||!input)return;
    box.replaceChildren();
    if(result.exact)return;
    if(!result.matches?.length){
        if(attempt){const msg=document.createElement('p');msg.textContent='Not in the answer bank. Try another answer.';box.append(msg)}
        return;
    }
    const label=document.createElement('div');label.className='match-label';label.textContent='DID YOU MEAN?';box.append(label);
    for(const answer of result.matches){const b=document.createElement('button');b.type='button';b.className='match-option';b.textContent='↳ '+answer;
        b.onclick=()=>{if(state?.phase!=='answer'||!$(id))return;$(id).value=answer;box.replaceChildren();$(id).focus()};
        box.append(b)}
}
async function lookupAnswer(id,attempt=false){
    const input=$(id);if(!input||state?.phase!=='answer')return null;
    const answer=input.value.trim(),round=state.round,room=code,seq=++lookupSeq[id];
    if(!answer||(!attempt&&answer.length<3)){showAnswerMatches(id,{matches:[]});return null}
    try{const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'lookup',code:room,token,round,answer})});
        if(!res.ok)return null;const result=await res.json();
        if(seq!==lookupSeq[id]||code!==room||state?.phase!=='answer'||state.round!==round||$(id)!==input||input.value.trim()!==answer)return null;
        showAnswerMatches(id,result,attempt);return result;
    }catch(e){return null}
}
function queueAnswerLookup(id){clearTimeout(lookupTimers[id]);lookupSeq[id]++;$(id+'Matches')?.replaceChildren();lookupTimers[id]=setTimeout(()=>lookupAnswer(id),160)}
async function submitWithMatch(id,action){
    const input=$(id);if(!input||busy||state?.phase!=='answer')return;
    const value=input.value.trim(),round=state.round,room=code;if(!value)return;
    clearTimeout(lookupTimers[id]);
    const result=await lookupAnswer(id,true);
    if(code!==room||state?.phase!=='answer'||state.round!==round||$(id)!==input||input.value.trim()!==value)return;
    if(result&&!result.exact&&result.matches.length){input.focus();return}
    if(action==='submit'&&result&&!result.exact){input.focus();return}
    if(await api(action,{answer:result?.exact?result.canonical:value})){if(action==='suggest'&&$(id)===input){input.value='';$(id+'Matches')?.replaceChildren()}}
}
$('invite').onclick=async()=>{const url=new URL(location.href);url.search='';url.searchParams.set('room',code);try{await navigator.clipboard.writeText(url.href);$('invite').textContent='Copied!';setTimeout(()=>$('invite').textContent='Copy invite ↗',1500)}catch(e){window.prompt('Copy this invite link:',url.href)}};
function updateClock(){if(!state||!$('clock'))return;if(state.phase==='answer'&&!state.settings.answerTime){$('clock').textContent='∞';return}const n=Math.max(0,(deadline-performance.now())/1000);$('clock').textContent=Math.ceil(n);$('clock').style.color=n<6&&state.phase==='answer'?'#ffc49d':'';if($('timerfill'))$('timerfill').style.width=Math.min(100,n/state.settings.answerTime*100)+'%'}
setInterval(updateClock,100);setInterval(async()=>{if(!code||busy||polling)return;polling=true;try{await api('state',{},true)}finally{polling=false}},600);

// Procedural underwater world. The shared game score remains server-authoritative.
const diveCanvas=$('diveworld'),ctx=diveCanvas.getContext('2d');
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const oceanEl=$('ocean'),veil=$('diveveil');
let world={room:'',target:0,depth:0,start:0,started:0,duration:0,max:7000,history:0,phase:'home',moving:false,lastFrame:0};
const seaZones=[
  [0,[15,39,57],[4,9,21],'SUNLIGHT ZONE'],
  [200,[12,30,49],[3,7,19],'TWILIGHT ZONE'],
  [1000,[10,21,42],[3,5,15],'MIDNIGHT ZONE'],
  [4000,[12,16,35],[3,4,12],'ABYSSAL ZONE'],
  [6000,[14,10,28],[2,3,10],'HADAL ZONE']
];
function renderRoundDots(s){const el=$('rounddots');const markup=Array.from({length:s.settings.roundCount},(_,i)=>{const r=s.history[i],c=r?(colors[r.tier]||'#77818a'):i===s.round?'#ff5b93':'#0a1524';return '<i style="--dot:'+c+'"></i>'}).join('');if(el.innerHTML!==markup)el.innerHTML=markup}
const rand=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)};
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const lerp=(a,b,t)=>a+(b-a)*t;
const mix=(a,b,t)=>a.map((v,i)=>Math.round(lerp(v,b[i],t)));
const rgb=a=>'rgb('+a.join(',')+')';
function zoneAt(d){let i=0;while(i+1<seaZones.length&&d>=seaZones[i+1][0])i++;return seaZones[i]}
function waterAt(d){let i=0;while(i+1<seaZones.length&&d>=seaZones[i+1][0])i++;const a=seaZones[i],b=seaZones[Math.min(i+1,seaZones.length-1)],t=a===b?0:clamp((d-a[0])/(b[0]-a[0]),0,1);return [mix(a[1],b[1],t),mix(a[2],b[2],t)]}
function setDepthReadout(d){const meters=Math.round(d),pct=clamp(d/world.max*100,0,100);$('depth').textContent=meters.toLocaleString()+'m';$('score').textContent=Math.round(d/10);$('depthfill').style.height=pct+'%';$('marker').style.top=pct+'%';$('divezone').textContent=zoneAt(meters)[3]+'  ·  '+meters.toLocaleString()+'m';$('zonecaption').textContent=(meters===0?'SURFACE':zoneAt(meters)[3])}
function stopDive(){world.moving=false;world.depth=world.target;oceanEl.classList.remove('diving','jackpot');veil.classList.remove('visible');setDepthReadout(world.depth)}
function resetDiveWorld(){world={room:'',target:0,depth:0,start:0,started:0,duration:0,max:7000,history:0,phase:'home',moving:false,lastFrame:0};stopDive()}
function updateDiveWorld(s){
  const target=s.score*10, same=world.room===s.code, added=s.history.length>world.history, newGame=s.history.length<world.history||target<world.target;
  world.max=s.settings.roundCount*1000;
  if(!same||newGame){world.room=s.code;world.target=target;stopDive()}
  else if(added&&s.phase==='result'&&target>world.target){
    world.start=world.depth;world.target=target;
    if(reducedMotion.matches){stopDive()}else{
      world.started=performance.now();world.duration=1200+Math.min(2600,(target-world.start)*2.3);world.moving=true;world.tier=s.result.tier;world.goldUntil=world.tier===5?world.started+world.duration+900:0;oceanEl.classList.toggle('jackpot',world.tier===5);
      $('divegain').textContent='↓ '+(target-world.start).toLocaleString()+' m';
      $('divebadge').textContent=s.result.label.toUpperCase()+'   +'+s.result.points;
      $('divebadge').style.color=colors[s.result.tier]||'#edf5ee';
      oceanEl.classList.add('diving');veil.classList.add('visible');
    }
  }else if(target!==world.target){world.target=target;stopDive()}
  if(world.moving&&s.phase!=='result')stopDive();
  world.history=s.history.length;world.phase=s.phase;
  if(!world.moving)setDepthReadout(world.depth);
}
function pixelKrill(x,y,scale,tilt,t){
  ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.rotate(tilt);ctx.scale(scale,scale);
  const gold=(world.goldUntil||0)>t, palette=gold?['#743b20','#b86f28','#e7a72e','#ffdb65','#fff1b0']:['#641a45','#a62b63','#ed477b','#ff729a','#ffb1bc'];
  const glow=ctx.createRadialGradient(0,1,2,0,1,20);glow.addColorStop(0,gold?'#ffc84644':'#ff376b40');glow.addColorStop(1,'#00000000');ctx.fillStyle=glow;ctx.fillRect(-20,-19,40,40);
  const r=(x,y,w,h,c)=>{ctx.fillStyle=palette[c];ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  // Original hand-built pixel sprite: tucked shrimp abdomen, visible legs and long antennae.
  r(-9,-7,12,10,0);r(-8,-8,9,10,2);r(-7,-8,7,2,3);r(-9,-5,3,4,3);r(-10,-5,2,2,4);
  ctx.fillStyle='#100d25';ctx.fillRect(-8,-5,2,2);ctx.fillStyle='#fff1de';ctx.fillRect(-8,-5,1,1);
  const segments=[[1,-6,6,7],[5,-3,5,7],[7,2,5,6],[5,7,5,5],[1,10,6,4],[-3,9,5,4]];
  segments.forEach(([x,y,w,h],i)=>{r(x,y,w,h,1);r(x,y,w-1,h-2,i%2?2:3);r(x,y,2,h-2,3);r(x+1,y,2,1,4)});
  r(-6,7,5,4,2);r(-9,5,5,3,3);r(-8,10,4,2,1);
  for(let j=0;j<5;j++){const xx=-5+j*2,yy=1+j*.5,dy=Math.round(Math.sin(t*.018+j)*1.2);r(xx-1,yy,1,3,3);r(xx-3,yy+2+dy,3,1,2);r(xx-4,yy+3+dy,1,2,1)}
  ctx.strokeStyle=palette[3];ctx.lineWidth=.65;ctx.beginPath();ctx.moveTo(-8,-6);ctx.quadraticCurveTo(-15,-18,-3,-19+Math.sin(t*.006)*1.4);ctx.quadraticCurveTo(2,-19,7,-15);ctx.moveTo(-8,-5);ctx.quadraticCurveTo(-18,-13,-11,-15);ctx.quadraticCurveTo(-6,-19,-1,-15);ctx.stroke();
  ctx.restore();
}
function drawFish(x,y,s,dir,d,seed){
  ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.scale(s*dir,s);
  ctx.fillStyle=d<400?'#89c5c8':d<1200?'#427b96':'#52658b';ctx.globalAlpha=d<400?.48:.3;
  ctx.fillRect(-6,-2,11,5);ctx.fillRect(-3,-4,6,2);ctx.fillRect(-3,3,6,2);ctx.fillRect(-9,-4,3,2);ctx.fillRect(-9,3,3,2);ctx.fillRect(-8,-2,2,5);ctx.fillRect(5,-1,2,3);
  ctx.fillStyle=d>1000?'#a9dfdb':'#17334f';ctx.globalAlpha=.8;ctx.fillRect(3,-1,1,1);if(d>1000&&seed%3===0){ctx.fillStyle='#a5efdc';ctx.fillRect(7,-6,1,3);ctx.fillRect(8,-7,2,1)}ctx.restore();
}
function drawJelly(x,y,s,t,d){
  ctx.save();ctx.translate(Math.round(x),Math.round(y));ctx.scale(s,s);ctx.globalAlpha=.27;ctx.fillStyle=d>1000?'#98a2ee':'#99e7e2';ctx.fillRect(-5,-5,10,5);ctx.fillRect(-8,-2,16,5);ctx.fillRect(-6,3,12,2);
  for(let j=0;j<4;j++)for(let k=0;k<8;k++){ctx.fillRect(-6+j*4+Math.round(Math.sin(t*.003+k*.7+j)*1.5),5+k*2,1,2)}ctx.restore();
}
function drawDive(t){
  if(!ctx)return;
  const w=Math.max(1,Math.round(oceanEl.clientWidth/1.8)),h=Math.max(1,Math.round(oceanEl.clientHeight/1.8));
  if(diveCanvas.width!==w||diveCanvas.height!==h){diveCanvas.width=w;diveCanvas.height=h}
  ctx.imageSmoothingEnabled=false;
  if(world.moving){const u=clamp((t-world.started)/world.duration,0,1);world.progress=u;const eased=u<.25?2.8*u*u:u>.78?1-Math.pow(1-u,2)*2.6:.175+(u-.25)*(.825-.175)/.53;world.depth=lerp(world.start,world.target,clamp(eased,0,1));setDepthReadout(world.depth);if(u>=1)stopDive()}
  const d=world.depth, [top,bottom]=waterAt(d),g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,rgb(top));g.addColorStop(1,rgb(bottom));ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  const camera=d*.62,now=reducedMotion.matches?0:t;
  if(d<500){ctx.save();ctx.globalAlpha=.023*(1-d/500);ctx.fillStyle='#c2f6ec';for(let i=0;i<6;i++){ctx.beginPath();ctx.moveTo(w*.45+i*8,0);ctx.lineTo(w*.05+i*w*.18,h);ctx.lineTo(w*.13+i*w*.18,h);ctx.closePath();ctx.fill()}ctx.restore()}
  // Far and near marine snow move at different speeds as the krill descends.
  for(let layer=0;layer<2;layer++){
    const cell=layer?23:37,scroll=camera*(layer?1.2:.6),first=Math.floor(scroll/cell)-1,count=Math.ceil(h/cell)+3;
    ctx.fillStyle=d>1000?'#b4c7e3':'#c0e4de';
    for(let row=first;row<first+count;row++)for(let col=0;col<Math.ceil(w/cell);col++){const seed=row*71+col*19+layer*333,x=col*cell+rand(seed)*cell,y=row*cell-scroll+rand(seed+1)*cell;ctx.globalAlpha=(layer?.08:.035)+rand(seed+2)*.13;let px=(x+Math.sin(now*.0004+seed)*2+w)%w;ctx.fillRect(Math.floor(px),Math.floor(y),layer&&rand(seed+3)>.78?2:1,1)}
  }
  ctx.globalAlpha=1;
  // Schools, solitary fish and drifting jellyfish occupy fixed depths in the scrolling world.
  const band=155,first=Math.floor(camera/band)-1,count=Math.ceil(h/band)+3;
  for(let row=first;row<first+count;row++){
    let yy=row*band-camera+rand(row+71)*band,xx=rand(row+51)*w,seed=row+1703,dir=rand(seed)>.5?1:-1;
    xx=((xx+dir*now*.006)%(w+40)+w+40)%(w+40)-20;
    if(rand(seed+4)>.55){drawJelly(xx,yy,1+rand(seed+7)*.8,now,d)}else{for(let j=0;j<(d<1000?3:1);j++)drawFish(xx+j*12*dir,yy+j*5,0.7+rand(seed+j)*.7,dir,d,seed+j)}
  }
  if(d<12){ctx.globalAlpha=.10;ctx.fillStyle='#83d9df';const sy=6-camera;for(let i=0;i<w;i+=3)ctx.fillRect(i,Math.floor(sy+Math.sin(i*.09+now*.001)*2),3,2);ctx.globalAlpha=1}
  // World-space depth markings slide upwards past the swimmer.
  ctx.save();ctx.font='7px monospace';ctx.textAlign='right';ctx.textBaseline='middle';
  const mPerPx=2.4, rulerOrigin=d-h*.23*mPerPx, firstTick=Math.ceil(rulerOrigin/50)*50;
  for(let meters=firstTick;meters<=rulerOrigin+h*mPerPx;meters+=50){
    if(meters<0)continue;const yy=(meters-rulerOrigin)/mPerPx,major=meters%200===0;
    ctx.globalAlpha=major?.42:.16;ctx.fillStyle='#77b9ce';ctx.fillRect(w-(major?11:6),Math.round(yy),major?10:5,1);
    if(major){ctx.globalAlpha=.42;ctx.fillText('-'+meters+'m',w-15,yy)}
  }
  ctx.restore();
  const x=Math.max(22,w*.061), p=world.moving?clamp(world.progress||0,0,1):0;
  const y=h*.23+(world.moving?Math.sin(p*Math.PI)*Math.min(40,h*.12):Math.sin(now*.002)*2);
  if(world.moving){
    const power=(world.target-world.start)/1000;
    for(let j=0;j<32;j++){const v=((now-world.started)*(.035+power*.045)+j*19)%120;ctx.globalAlpha=(1-v/120)*(.15+power*.35);ctx.fillStyle=world.tier===5?'#ffe18b':'#8dd3de';ctx.fillRect(Math.round(x+(rand(j+91)-.5)*28),Math.round(y-v*.85),j%7===0?2:1,2+Math.round(power*4))}
    ctx.globalAlpha=1;
    if(world.tier>=3){const c=world.tier===5?'255,207,91':'111,217,243';ctx.save();ctx.strokeStyle='rgba('+c+','+(1-p)*.22+')';ctx.lineWidth=1;for(let i=0;i<3;i++){let u=(p+i*.25)%1;ctx.beginPath();ctx.ellipse(x,y,8+u*25,4+u*10,0,0,Math.PI*2);ctx.stroke()}ctx.restore()}
  }
  pixelKrill(x,y,1.13,world.moving?Math.sin(p*Math.PI)*.65:.03,now);
  if((world.goldUntil||0)>now){for(let j=0;j<12;j++){let angle=j*2.4+now*.001,r=12+rand(j+6)*19;ctx.globalAlpha=.35+.4*Math.abs(Math.sin(now*.008+j));ctx.fillStyle='#ffdb7d';const xx=Math.round(x+Math.cos(angle)*r),yy=Math.round(y+Math.sin(angle)*r);ctx.fillRect(xx-2,yy,5,1);ctx.fillRect(xx,yy-2,1,5)}ctx.globalAlpha=1}
  requestAnimationFrame(drawDive);
}
requestAnimationFrame(drawDive);
home();if(session?.code&&session?.token&&(!inviteCode||inviteCode.toUpperCase()===session.code)){code=session.code;token=session.token;api('state',{},true)}
