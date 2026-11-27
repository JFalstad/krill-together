import json, os, random, re, secrets, socket, threading, time, unicodedata, webbrowser
from difflib import SequenceMatcher
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
ROOT=Path(__file__).resolve().parent
POINTS=[10,15,30,60,85,100]
TIERS=['Plankton','Too Clever','Schooler','Rare','Deep Cut','One in a Krillion']
def norm(s):
    return re.sub(r'[^a-z0-9+#]','',unicodedata.normalize('NFKD',s.lower()))
QUESTIONS=[]
for line in (ROOT/'questions.txt').read_text(encoding='utf-8').splitlines():
    if not line.strip(): continue
    prompt,*groups=line.split('|'); assert len(groups)==6,prompt
    bank={}; examples=[]
    for tier,group in enumerate(groups):
        for word in group.split(','):
            aliases=word.split('='); canonical=aliases[0]
            for alias in aliases: bank[norm(alias)]=(tier,canonical)
            if tier==5: examples.append(canonical)
    if prompt=='Name a US national park.':
        for tier, canonical in list(bank.values()):
            for alias in (canonical+' National Park',canonical+' National Park and Preserve',canonical+' NP'):
                bank[norm(alias)]=(tier,canonical)
        for alias, canonical in {'National Park of American Samoa':'American Samoa','Mt Rainier':'Mount Rainier','Smoky Mountains':'Great Smoky Mountains','Great Smokies':'Great Smoky Mountains','Black Canyon':'Black Canyon of the Gunnison','Wrangell Saint Elias':'Wrangell St Elias','Redwood National and State Parks':'Redwood','Hawaii Volcanoes National Park':'Hawaii Volcanoes'}.items():
            if norm(canonical) in bank: bank[norm(alias)]=bank[norm(canonical)]
    QUESTIONS.append((prompt,bank,examples))
def edit_distance(a,b):
    prev=list(range(len(b)+1)); older=None
    for i,x in enumerate(a,1):
        row=[i]
        for j,y in enumerate(b,1):
            v=min(row[-1]+1,prev[j]+1,prev[j-1]+(x!=y))
            if older is not None and j>1 and x==b[j-2] and a[i-2]==y:
                v=min(v,older[j-2]+1)
            row.append(v)
        older,prev=prev,row
    return prev[-1]
def answer_matches(bank,answer):
    key=norm(answer)
    if key in bank:
        return dict(exact=True,canonical=bank[key][1],matches=[])
    if len(key)<3: return dict(exact=False,matches=[])
    ranked={}
    for alias, (_,canonical) in bank.items():
        # Allow only close spellings, sound-alike word forms and meaningful prefixes.
        if len(alias)<3: continue
        common=min(len(key),len(alias)); diff=abs(len(key)-len(alias))
        prefix=alias.startswith(key) and len(key)>=4 and len(key)/len(alias)>=0.48
        if diff>max(3,len(key)//3) and not prefix: continue
        ratio=SequenceMatcher(None,key,alias,autojunk=False).ratio()
        limit=1 if common<=4 else 2 if common<=8 else 3
        distance=edit_distance(key,alias)
        if not (distance<=limit and ratio>=0.60 or ratio>=0.82 or prefix):
            continue
        score=ratio+(.12 if prefix else 0)-.025*distance
        ranked[canonical]=max(score,ranked.get(canonical,-1))
    return dict(exact=False,matches=sorted(ranked,key=lambda x:(-ranked[x],x))[:3])
DEFAULT_SETTINGS=dict(answerTime=60,previewTime=3,roundCount=7)
rooms={}; lock=threading.RLock()
class Error(Exception): pass
def require(ok,msg):
    if not ok: raise Error(msg)
def set_settings(r, values):
    require(isinstance(values,dict),'Invalid settings.')
    current=r['settings'].copy()
    for key, allowed in [('answerTime',(25,45,60,90,120,0)),('previewTime',(0,3,5,10)),('roundCount',(7,10,15,20))]:
        value=values.get(key,current[key])
        require(type(value) is int and value in allowed,'Invalid '+key+'.')
        current[key]=value
    require(current['roundCount']<=len(QUESTIONS),'Not enough categories.')
    r['settings']=current
def begin_round(r):
    preview=r['settings']['previewTime']; answer=r['settings']['answerTime']
    phase='preview' if preview else 'answer'
    deadline=time.time()+preview if preview else (time.time()+answer if answer else 0)
    r.update(phase=phase,deadline=deadline,suggestions={},votes={},result=None)
def new_dive(r):
    used=r.get('deck',[]); pool=[i for i in range(len(QUESTIONS)) if i not in used]
    count=r['settings']['roundCount']
    if len(pool)<count: pool=list(range(len(QUESTIONS)))
    r.update(deck=random.sample(pool,count),round=0,score=0,history=[]); begin_round(r)
def finish_round(r,answer='',reason='Skipped'):
    q=QUESTIONS[r['deck'][r['round']]]; match=q[1].get(norm(answer))
    tier=match[0] if match else -1; pts=POINTS[tier] if match else 0
    r['score']+=pts; result=dict(prompt=q[0],answer=match[1] if match else '',tier=tier,label=TIERS[tier] if match else reason,points=pts,examples=q[2]); r['history'].append(result)
    r.update(phase='result',deadline=0,result=result)
def tick(r):
    now=time.time()
    if r['phase']=='preview' and now>=r['deadline']:
        r['phase']='answer';r['deadline']=r['deadline']+r['settings']['answerTime'] if r['settings']['answerTime'] else 0
    if r['phase']=='answer' and r['deadline'] and now>=r['deadline']: finish_round(r,reason='Time expired')
def view(r,token):
    tick(r); now=time.time(); me=r['members'][token]['id']; host=r['members'][r['host']]['id']; phase=r['phase']
    members=[dict(id=m['id'],name=m['name'],online=now-m['seen']<12) for m in r['members'].values()]
    suggestions=[dict(id=k,answer=v['answer'],author=v['author'],votes=sum(x==k for x in r['votes'].values())) for k,v in r.get('suggestions',{}).items()]
    suggestions.sort(key=lambda x:-x['votes'])
    return dict(code=r['code'],me=me,host=host,members=members,phase=phase,round=r.get('round',0),score=r.get('score',0),remaining=max(0,r.get('deadline',0)-now),prompt=QUESTIONS[r['deck'][r['round']]][0] if phase in ('preview','answer','result') else '',suggestions=suggestions,myVote=r.get('votes',{}).get(me),result=r.get('result'),history=r.get('history',[]),questionCount=len(QUESTIONS),settings=r['settings'])
def join(r,name):
    require(len(r['members'])<24,'Room is full.');token=secrets.token_urlsafe(24);r['members'][token]=dict(id=secrets.token_hex(6),name=name,seen=time.time());return token
def handle(d):
    now=time.time(); action=d.get('action'); code=str(d.get('code','')).upper().strip(); token=d.get('token'); name=str(d.get('name','')).strip()[:24]
    for c in list(rooms):
        if now-rooms[c]['updated']>14400: del rooms[c]
    if action=='create':
        require(name,'Enter a display name.');require(len(rooms)<200,'Server is full.')
        while True:
            code=''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(6))
            if code not in rooms:break
        r=dict(code=code,members={},phase='lobby',updated=now,settings=DEFAULT_SETTINGS.copy());rooms[code]=r;token=join(r,name);r['host']=token
    else:
        require(code in rooms,'Room not found. Check the code or create a new room.');r=rooms[code]
        if action=='join' and token not in r['members']:
            require(name,'Enter a display name.');token=join(r,name)
        require(isinstance(token,str) and token in r['members'],'Join the room first.');r['members'][token]['seen']=now;tick(r)
        me=r['members'][token]['id']; host=token==r['host'];phase=r['phase']
        if action in ('start','next','skip','submit','settings'):
            require(host,'Only the host can control the dive.')
        if action=='lookup':
            require(phase=='answer','The answer window is closed.')
            require(d.get('round')==r['round'],'The question changed.')
            return answer_matches(QUESTIONS[r['deck'][r['round']]][1],str(d.get('answer',''))[:100])
        if action=='settings':
            require(phase in ('lobby','end'),'Settings can only change between dives.');set_settings(r,d.get('settings'))
        elif action=='start':
            require(phase in ('lobby','end'),'Finish the current dive first.')
            if 'settings' in d: set_settings(r,d['settings'])
            new_dive(r)
        elif action=='next':
            require(phase=='result','The round is not finished.')
            if r['round']==len(r['deck'])-1:r['phase']='end'
            else:r['round']+=1;begin_round(r)
        elif action=='skip':
            require(phase=='answer','Wait for the answer window.');finish_round(r)
        elif action=='submit':
            require(phase=='answer','The answer window is closed.');a=str(d.get('answer','')).strip()[:100];require(a,'Enter an answer.');require(norm(a) in QUESTIONS[r['deck'][r['round']]][1],'Answer not recognized. Try another while time remains.');finish_round(r,a)
        elif action=='suggest':
            require(phase=='answer','Suggestions open when the clock starts.');a=str(d.get('answer','')).strip()[:100];require(norm(a),'Enter an answer.');key=norm(a)
            require(len(r['suggestions'])<60 or key in r['suggestions'],'Suggestion limit reached.')
            if key not in r['suggestions']:r['suggestions'][key]=dict(answer=a,author=r['members'][token]['name'])
            r['votes'][me]=key
        elif action=='vote':
            require(phase=='answer','Voting is closed.');key=d.get('id');require(isinstance(key,str) and key in r['suggestions'],'Suggestion not found.');r['votes'][me]=key
        elif action=='takeover':
            require(now-r['members'][r['host']]['seen']>30,'Host is still connected.');r['host']=token
        elif action not in ('join','state'):raise Error('Unknown action.')
    r['updated']=now;r['members'][token]['seen']=now;return dict(token=token,state=view(r,token))
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        p=urlparse(self.path).path
        files={'/':'index.html','/style.css':'style.css','/app.js':'app.js','/ocean.svg':'ocean.svg'}
        if p not in files:self.send_error(404);return
        name=files[p];b=(ROOT/name).read_bytes();typ={'html':'text/html','css':'text/css','js':'text/javascript','svg':'image/svg+xml'}[name.split('.')[-1]]
        self.send_response(200);self.send_header('Content-Type',typ+'; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-cache');self.send_header('X-Content-Type-Options','nosniff');self.end_headers();self.wfile.write(b)
    def do_POST(self):
        if self.path!='/api':self.send_error(404);return
        try:
            n=int(self.headers.get('Content-Length','0'));require(0<n<=8192,'Invalid request size.');d=json.loads(self.rfile.read(n));require(isinstance(d,dict),'Invalid request.')
            with lock:result=handle(d)
            status=200
        except (Error,ValueError,TypeError,KeyError) as e:status=400;result={'error':str(e)}
        b=json.dumps(result,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
    def log_message(self,*args):pass
if __name__=='__main__':
    port=int(os.environ.get('PORT','8080'));server=ThreadingHTTPServer(('0.0.0.0',port),Handler)
    print(f'Open http://localhost:{port} — keep this window open.',flush=True)
    try:
        ip=socket.gethostbyname(socket.gethostname());print(f'Possible local network address: http://{ip}:{port}',flush=True)
    except OSError:pass
    if os.environ.get('NO_BROWSER')!='1':threading.Timer(0.8,lambda:webbrowser.open(f'http://localhost:{port}')).start()
    try:server.serve_forever()
    except KeyboardInterrupt:pass
