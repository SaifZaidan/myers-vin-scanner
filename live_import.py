"""Live public listing importer; no saved inventory fallback."""
import json, os, re, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from urllib.error import HTTPError
from scripts.refresh import Source, extract_vehicle, clean, safe_url, DEALER_ADDRESSES, listing_id, UA
from scripts.vehicle_facts import source_facts, attach_facts
ORIGIN = 'https://myers-vin-scanner.onrender.com'
lock = threading.Lock()
last_request = 0
def import_listing(url):
    p=urlparse(url)
    if p.scheme != 'https' or not re.fullmatch(r'/vehicles/\d{4}/[^/]+/[^/]+/[^/]+/[^/]+/(?:ad)?\d+/?',p.path,re.I):
        raise ValueError('Paste an individual official Myers vehicle listing URL.')
    if p.hostname in ('myerscadillacgm.ca','myerscadillac.ca'):
        url='https://www.'+p.hostname+p.path+('?' + p.query if p.query else '')
    url=safe_url(url)
    source=Source()
    if not source.robots_for(url).can_fetch(UA,url):
        raise ValueError('Myers does not permit automated retrieval of this listing.')
    v=extract_vehicle(source.raw(url))
    company=v.get('company_data',{})
    expected=DEALER_ADDRESSES.get(str(company.get('company_id')))
    if not expected or expected!=clean(company.get('company_address')).lower() or clean(company.get('company_city')).lower()!='ottawa':
        raise ValueError('This is not a 1200 Baseline listing.')
    if str(v.get('ad_id',''))!=listing_id(url) or v.get('date_sold'):
        raise ValueError('Listing identity mismatch or sold vehicle.')
    vin=clean(v.get('vin')).upper()
    if not re.fullmatch(r'[A-HJ-NPR-Z0-9]{17}',vin): raise ValueError('Missing valid VIN.')
    result={k:clean(v.get(k)) for k in ('year','make','model','trim')}
    result.update(vin=vin,stock=clean(v.get('stock_number')),price=v.get('final_price') or v.get('sale_price'),condition=clean(v.get('sale_class')),fuel=clean(v.get('fuel_type')),transmission=clean(v.get('transmission')),exterior=clean(v.get('exterior_color')),description=clean(v.get('description')),source_url=url)
    mileage=v.get('odometer')
    result['mileage']=mileage if isinstance(mileage,(int,float,str)) else ''
    return result
class Handler(BaseHTTPRequestHandler):
    def reply(self,status,data):
        body=json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.send_header('Access-Control-Allow-Origin',ORIGIN)
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self):
        global last_request
        p=urlparse(self.path)
        if p.path=='/health': return self.reply(200,{'ok':True})
        if p.path!='/import': return self.reply(404,{'error':'Not found'})
        if not lock.acquire(blocking=False): return self.reply(429,{'error':'Another import is running.'})
        try:
            if time.monotonic()-last_request<3: return self.reply(429,{'error':'Please retry after the previous request.'})
            last_request=time.monotonic()
            url=parse_qs(p.query).get('url',[''])[0]
            if len(url)>2048: raise ValueError('URL too long.')
            self.reply(200,import_listing(url))
        except HTTPError as e: self.reply(502,{'error':f'Myers returned HTTP {e.code}. No saved data substituted.'})
        except ValueError as e: self.reply(422,{'error':str(e)})
        except Exception: self.reply(502,{'error':'Live Myers retrieval failed. No saved data substituted.'})
        finally: lock.release()
ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','10000'))),Handler).serve_forever()
