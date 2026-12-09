"""Run after docker compose up: python tests/smoke.py"""
import json,urllib.request
base='http://localhost:8000/api/'
def get(path):
 with urllib.request.urlopen(base+path) as r:return json.load(r)
assert get('overview')['counts']['restaurants']>=3
for i in range(17):assert 'rows' in get('query?id='+str(i))
for t in ['Restaurant','DiningTable','Customer','CustomerProfile','Reservation','TableAssignment','Payment','ReservationAudit']:
 assert 'rows' in get('records?table='+t)
 assert 'rows' in get('schema?table='+t)
assert isinstance(get('mongo'),list)
print('Read-only integration smoke checks passed')
