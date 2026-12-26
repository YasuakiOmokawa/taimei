import json,subprocess,sys,datetime,collections,concurrent.futures as cf
GH='gh'
def api(p):
    r=subprocess.run([GH,'api',p],capture_output=True,text=True); return json.loads(r.stdout) if r.returncode==0 else {}
def ts(s): return datetime.datetime.fromisoformat(s.replace('Z','+00:00'))
def pct(a,p):
    a=sorted(a); k=(len(a)-1)*p/100; f=int(k); c=min(f+1,len(a)-1); return a[f]+(a[c]-a[f])*(k-f)
repo=sys.argv[1]; days=sys.argv[2:]
runs=[]
for d in days:
    for h in (0,6,12,15,18,21):
        w=f'{d}T{h:02d}:00:00Z..{d}T{min(h+2,23):02d}:59:59Z'
        runs+=[r['id'] for r in api(f'repos/{repo}/actions/runs?created={w}&per_page=12&status=completed').get('workflow_runs',[])]
def jobs(i): return api(f'repos/{repo}/actions/runs/{i}/jobs?per_page=100&filter=latest').get('jobs',[])
q=collections.defaultdict(list)
with cf.ThreadPoolExecutor(8) as ex:
    for js in ex.map(jobs,runs):
        for j in js:
            if not j.get('started_at') or not j.get('labels') or j['conclusion'] in('skipped','cancelled',None): continue
            l=j['labels'][0]; g='arm64' if l.endswith('-arm') and l.startswith('ubuntu') else 'x64' if l.startswith('ubuntu') else None
            if g: q[g].append(((ts(j['started_at'])-ts(j['created_at'])).total_seconds(),ts(j['started_at']).hour))
for g,v in q.items():
    a=[x for x,_ in v]; print(repo,g,'n',len(a),'p50 %.0f p90 %.0f p99 %.0f'%tuple(pct(a,p) for p in (50,90,99)))
