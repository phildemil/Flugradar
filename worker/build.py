import json
s=open('worker.js',encoding='utf-8').read()
a=json.load(open('airports.json',encoding='utf-8'))
i=s.index('/*AIRPORTS*/')+12;j=s.index('/*END*/')
open('/tmp/worker.built.js','w',encoding='utf-8').write(s[:i]+json.dumps(a,ensure_ascii=False,separators=(',',':'))+s[j:])
