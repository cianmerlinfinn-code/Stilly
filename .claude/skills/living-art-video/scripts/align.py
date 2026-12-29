# Lines two speech-model transcripts up with one agreed lyric and trims each word to the vocal.
# Expects: lyrics.txt (one line per lyric line), w_med.json and w_large.json ([word, start, end, prob]),
# and 16 kHz mono vocal stems. Writes words.json and venv.npy (vocal loudness, 100 per second).
import json,re,difflib,numpy as np,scipy.io.wavfile as W
nz=lambda s:re.sub(r"[^a-z]",'',s.lower())
L=[l.strip().split() for l in open('lyrics.txt') if l.strip()]
C=[(i,w) for i,l in enumerate(L) for w in l]; key=[nz(w) for _,w in C]
def hyp(f):
    o=[]
    for w,a,b,p in json.load(open(f)):
        if w.startswith('-') and o: o[-1][0]+=w; o[-1][2]=b
        else: o.append([w,a,b,p])
    return o
def al(h):
    r=[None]*len(key); s=difflib.SequenceMatcher(None,key,[nz(x[0]) for x in h],autojunk=False)
    for t,a,b,c,d in s.get_opcodes():
        if t=='equal':
            for k in range(b-a): r[a+k]=(h[c+k][1],h[c+k][2])
        elif t=='replace':
            t0,t1=h[c][1],h[d-1][2]; ln=np.cumsum([0]+[len(k)+1 for k in key[a:b]])/sum(len(k)+1 for k in key[a:b])
            if d-c==b-a: 
                for k in range(b-a): r[a+k]=(h[c+k][1],h[c+k][2])
            else:
                for k in range(b-a): r[a+k]=(t0+(t1-t0)*ln[k],t0+(t1-t0)*ln[k+1])
    return r
A,B=al(hyp('w_med.json')),al(hyp('w_large.json'))
d=np.array([a[0]-b[0] for a,b in zip(A,B) if a and b]); print('both',len(d),'median',np.median(d).round(3),'p90',np.percentile(abs(d),90).round(3),'missing',[(i,key[i]) for i in range(len(key)) if not A[i] and not B[i]])
for i,(a,b) in enumerate(zip(A,B)):
    if a and b and abs(a[0]-b[0])>.35: print('diff',key[i],np.round(a,2),np.round(b,2))
sr,v1=W.read('v1_16.wav'); _,v2=W.read('v2_16.wav'); vx=v1.astype(float)+v2
e=np.sqrt(np.convolve(vx**2,np.ones(480)/480,'same')[::160]); e/=np.percentile(e[e>e.max()*.02],90)
R=[]
for i in range(len(key)):
    q=[x for x in(A[i],B[i]) if x]
    # both: whisper stretches backwards over pauses, so the later start is the better one
    R.append([max(x[0] for x in q),np.mean([x[1] for x in q])] if q else None)
for i in range(len(R)):
    if R[i] is None:
        a=R[i-1][1]; j=next((k for k in range(i,len(R)) if R[k]),None); b=R[j][0] if j else a+.4; R[i]=[a,max(b,a+.12)]
for i in range(len(R)):
    if i and R[i][0]<R[i-1][0]+.07: R[i][0]=R[i-1][0]+.07
for i in range(len(R)):
    a,b=R[i]; n=R[i+1][0] if i+1<len(R) else b+.5
    b=min(max(b,a+.09),n); i0,i1=int(a*100),max(int(b*100),int(a*100)+8); seg=e[i0:i1]
    q=np.where(seg[:int(len(seg)*.7)]<.09)[0]
    if len(q) and (i==0 or a-R[i-1][1]>-.05): a=min((i0+q[-1]+1)/100,b-.07)
    ok=np.where(e[int(a*100):i1]>.12)[0]
    if len(ok): b=min(b,(int(a*100)+ok[-1]+2)/100)
    R[i]=[a,max(b,a+.07)]
json.dump([[w,l,float(a),float(b)] for (l,w),(a,b) in zip(C,R)],open('words.json','w')); np.save('venv.npy',e)
st=[r[0] for r in R]; print(len(R),'monotonic',all(np.diff(st)>0),'voiced share',np.mean([e[int(a*100):int(b*100)+1].mean()>.15 for a,b in R]).round(3))
import itertools
ls=[(k,[x for x in g]) for k,g in itertools.groupby(zip(C,R),key=lambda t:t[0][0])]
print(' '.join(f"{g[0][1][0]:.1f}-{g[-1][1][1]:.1f}" for k,g in ls))
