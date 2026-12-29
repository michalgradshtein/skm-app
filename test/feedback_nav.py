"""How students move: every way into the feedback, out of it and back. Usage: python3 test/feedback_nav.py <outdir>"""
import os, sys
from playwright.sync_api import sync_playwright
B='http://localhost:4173'; here=os.path.dirname(os.path.abspath(__file__)); O=sys.argv[1]; os.makedirs(O,exist_ok=True)
SEED=open(here+'/a11y/seed.js').read()+open(here+'/feedback_seed.js').read()
INIT=SEED+"\nif(!localStorage.getItem('skm-mockdb')){__seed();__seedFeedback();}"
bad=0
def ok(n,c):
    global bad; print('PASS' if c else 'FAIL',n); bad+=not c
VIS="[...document.querySelectorAll('.nav a,.nav span')].every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1})"
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); errs=[]
    def ctx(w=390,extra=''):
        c=b.new_context(viewport={'width':w,'height':844},device_scale_factor=2,locale='he-IL',timezone_id='Asia/Jerusalem'); c.add_init_script(INIT+extra); return c
    def pg(c,u,path):
        x=c.new_page(); x.on('pageerror',lambda e:errs.append(str(e))); x.goto(f'{B}{path}?as={u}'); x.wait_for_timeout(900); return x
    at=lambda x: x.evaluate('location.pathname+location.search').replace('?as=u1','').replace('&as=u1','')
    w8=lambda x: x.wait_for_timeout(500)
    tab=lambda x,t: x.locator('.nav').get_by_text(t,exact=True)
    c=ctx(); s=pg(c,'u1','/'); s.screenshot(path=O+'/home.png')
    ok('phone 390: every tab is in view', s.evaluate(VIS) and tab(s,'משוב').count()==1)
    s.set_viewport_size({'width':360,'height':740}); ok('phone 360: every tab is in view', s.evaluate(VIS) and s.evaluate('document.documentElement.scrollWidth<=innerWidth')); s.screenshot(path=O+'/home360.png'); s.set_viewport_size({'width':390,'height':844})
    ok('group page: no feedback button, a note on the personal zone card', s.get_by_role('link',name='למשוב').count()==0 and s.get_by_text('המשוב שלך להצגות פתוח').count()==1)
    s.get_by_role('link',name='לאזור האישי').click(); w8(s); s.screenshot(path=O+'/zone.png'); s.get_by_role('link',name='למשוב').click(); w8(s); ok('personal zone button -> list', at(s)=='/feedback')
    s.go_back(); w8(s); ok('back -> personal zone', at(s)=='/me'); tab(s,'משוב').click(); w8(s); ok('tab -> list, marked', at(s)=='/feedback' and s.locator('.nav a[aria-current=page]').inner_text()=='משוב')
    s.evaluate('scrollTo(0,9999)'); s.locator('.fb-team a').first.click(); w8(s); ok('a team opens at its top', at(s)=='/feedback/g2' and s.evaluate('scrollY')==0)
    s.locator('#fb-item-0 label').nth(3).click(); tab(s,'דף הקבוצה').click(); w8(s); ok('leaving right after an answer', at(s)=='/group')
    tab(s,'משוב').click(); w8(s); ok('the list says draft', 'טיוטה' in s.locator('.fb-team').first.inner_text()); s.locator('.fb-team a').first.click(); w8(s); ok('the answer is still there', s.locator('.fb-opt.on').count()==1)
    for i in range(11): s.locator(f'#fb-item-{i} label').nth(3).click()
    s.get_by_text('לשאלות על המפות').click(); w8(s); ok('step 2 opens at its top', s.evaluate('scrollY')==0)
    s.locator('.fb-mapbtn').click(); w8(s); ok('map is full screen', s.locator('.fb-full').count()==1); s.go_back(); w8(s); ok("phone's back closes the map and stays in the questions", s.locator('.fb-full').count()==0 and s.locator('.fb-q').count()==2)
    s.locator('.fb-mapbtn').click(); w8(s); s.locator('.fb-full').get_by_text('חזרה לשאלות').click(); w8(s); ok('the button closes it too', s.locator('.fb-full').count()==0 and s.locator('.fb-q').count()==2)
    s.get_by_text('הגשת המשוב',exact=True).click(); w8(s); s.go_back(); w8(s); ok('back with the confirm window open: ratings, no window', s.get_by_role('dialog').count()==0 and s.locator('.fb-opt').count()==55)
    s.get_by_text('לשאלות על המפות').click(); w8(s); s.get_by_text('חזרה לדירוג').click(); w8(s); ok('"back to ratings"', s.locator('.fb-opt').count()==55); s.go_back(); w8(s); ok('then back -> list, not forward again', at(s)=='/feedback')
    s.locator('.fb-team a').first.click(); w8(s); s.reload(); s.wait_for_timeout(900); ok('refresh keeps the draft', s.locator('.fb-opt.on').count()==11)
    s.get_by_text('לשאלות על המפות').click(); w8(s); s.reload(); s.wait_for_timeout(900); ok('refresh stays in step 2', s.locator('.fb-q').count()==2)
    s.get_by_text('הגשת המשוב',exact=True).click(); s.get_by_role('dialog').get_by_role('button',name='הגשה').click(); s.wait_for_timeout(900); ok('submitted', s.get_by_text('המשוב הוגש').count()==1); s.screenshot(path=O+'/done.png')
    s.go_back(); w8(s); ok('back after submitting -> list', at(s)=='/feedback'); s.locator('.fb-team a').first.click(); w8(s); s.get_by_role('link',name='לצוותים האחרים').click(); w8(s); ok('to the other teams', at(s)=='/feedback')
    for t,path in (('האזור האישי','/me'),('המפה','/map')): 
        tab(s,t).click(); s.wait_for_timeout(900); ok('tab '+t, at(s)==path); s.go_back(); w8(s); ok('and back', at(s)=='/feedback')
    m=pg(c,'u1','/map'); m.screenshot(path=O+'/map.png'); ok('map page: every tab in view, feedback too', m.evaluate(VIS) and tab(m,'משוב').count()==1); tab(m,'משוב').click(); w8(m); ok('map -> feedback', at(m)=='/feedback'); m.set_viewport_size({'width':1360,'height':860}); m.goto(B+'/map'); m.wait_for_timeout(900); m.screenshot(path=O+'/map_wide.png'); m.close()
    s.close()
    d=pg(c,'u1','/feedback/g2'); ok('a direct link opens the team', d.locator('h1').inner_text()=='גשרים'); d.close()
    n=pg(ctx(),'u4','/'); ok('no team: the feedback card is on the groups page', n.get_by_role('link',name='למשוב').count()==1); ok('no team: groups and feedback tabs', tab(n,'הקבוצות').count()==1 and tab(n,'משוב').count()==1); tab(n,'משוב').click(); w8(n); tab(n,'הקבוצות').click(); w8(n); ok('and back to the groups', '/groups' in n.url)
    PATCH="\n{const k='skm-mockdb',x=JSON.parse(localStorage.getItem(k));Object.assign(x.docs['courses/test-course'],%s);localStorage.setItem(k,JSON.stringify(x));}"
    x=pg(ctx(extra=PATCH%"{feedbackOpen:[],feedbackOpened:[],feedbackNow:null}"),'u1','/'); ok('before the first presentation: no tab', tab(x,'משוב').count()==0)
    x=pg(ctx(extra=PATCH%"{feedbackOpen:['g2'],feedbackOpened:['g2']}"),'v1','/'); ok('only my own team opened: tab, no button', tab(x,'משוב').count()==1 and x.get_by_role('link',name='למשוב').count()==0)
    x=pg(ctx(extra=PATCH%"{feedbackDeadline:{__ts:1}}"),'u1','/'); print('deadline sample:', x.locator('.nav').inner_text().split())
    x=pg(ctx(extra=PATCH%"{feedbackOpen:[]}"),'u1','/'); ok('everything closed: the tab stays', tab(x,'משוב').count()==1)
    t=pg(ctx(1100),'teacher','/feedback'); ok('instructor on the student link -> admin', '/admin' in t.url); t.get_by_role('link',name='למשוב העמיתים').click(); w8(t); t.get_by_role('link',name='ציוני העמיתים').first.click(); w8(t); ok('peer scores: opens at the table, one row per student', abs(t.evaluate("document.querySelector('#peers').getBoundingClientRect().top"))<200 and t.locator('#peers tbody tr').count()>=1); t.go_back(); w8(t); t.get_by_role('link',name='הציון שלי והפירוט').first.click(); w8(t); t.get_by_role('link',name='כל הצוותים').click(); w8(t); t.get_by_role('link',name='חזרה לניהול').click(); w8(t); ok('instructor: in, team, back, back', t.url.split('?')[0].endswith('/admin'))
    ok('no page errors', not errs); print(errs[:3]); b.close()
print('ALL PASS' if not bad else f'{bad} FAILED')
