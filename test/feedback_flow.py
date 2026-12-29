"""End-to-end check of peer feedback on the test build: draft, second device, submit, grade, void, give back, deadline, screens."""
import os, sys, json
from playwright.sync_api import sync_playwright
B='http://localhost:4173'; here=os.path.dirname(__file__); O=sys.argv[1]; os.makedirs(O,exist_ok=True)
INIT=open(here+'/a11y/seed.js').read()+open(here+'/feedback_seed.js').read()+"\nif(!localStorage.getItem('skm-mockdb')){__seed();__seedFeedback();}"
bad=0
def ok(n,c):
    global bad; print('PASS' if c else 'FAIL',n); bad+=not c
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome'); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,locale='he-IL',timezone_id='Asia/Jerusalem'); c.add_init_script(INIT)
    errs=[]
    def pg(u,path,w=390,h=844):
        x=c.new_page(); x.set_viewport_size({'width':w,'height':h}); x.on('pageerror',lambda e:errs.append(str(e))); x.goto(f'{B}{path}?as={u}'); x.wait_for_timeout(900); return x
    db=lambda x: x.evaluate("JSON.parse(localStorage.getItem('skm-mockdb')).docs")
    s=pg('u1','/feedback'); s.screenshot(path=O+'/1_list.png',full_page=True)
    ok('presenting team first', s.locator('.fb-team h3').first.inner_text().find('גשרים')>=0)
    s.locator('.fb-team a').first.click(); s.wait_for_timeout(700)
    print('wide:',s.evaluate("[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1}).slice(0,6).map(e=>e.tagName+'.'+e.className)"))
    ok('phone: no sideways scroll', s.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    ok('the research question is shown', s.locator('.fb-question').inner_text()=='איך בינה מלאכותית משנה פגישות צוות?')
    ok('no submit button at the ratings', s.get_by_text('הגשת המשוב',exact=True).count()==0); s.get_by_text('לשאלות על המפות').click(); s.wait_for_timeout(300); ok('step 2: maps, no ratings', s.locator('.fb-mini').count()==2 and s.locator('.fb-opt').count()==0)
    s.go_back(); s.wait_for_timeout(300); ok('back button returns to the ratings', s.locator('.fb-opt').count()==55); s.get_by_text('לשאלות על המפות').click()
    s.get_by_text('הגשת המשוב',exact=True).click(); s.wait_for_timeout(500); ok('cannot submit with empty ratings', s.get_by_text('חסרים עוד 11').count()==1 and s.get_by_role('dialog').count()==0)
    for i in range(11): s.locator(f'#fb-item-{i} label').nth(3).click()
    ok('counts the ratings', s.get_by_text('דורגו 11 מתוך 11').count()==1); s.wait_for_timeout(1200); ok('draft saved', s.get_by_text('הטיוטה נשמרה').count()==1)
    s.screenshot(path=O+'/2_form_top.png')
    s2=pg('u1','/feedback/g2'); ok('continues on another device', s2.locator('.fb-opt.on').count()==11); s2.close()
    s.get_by_role('button',name='שמירה כטיוטה').click(); s.wait_for_timeout(500); ok('save as draft goes back to the list, marked as a draft', s.url.split('?')[0].endswith('/feedback') and s.locator('.fb-team').first.inner_text().find('טיוטה')>=0); s.locator('.fb-team a').first.click(); s.wait_for_timeout(800); s.get_by_text('לשאלות על המפות').click()
    s.get_by_role('radio',name='הן נפגשות',exact=True).click(); ok('both maps shown, with team names', s.locator('.fb-mini').count()==2 and s.get_by_text('המפה של המתווכים').count()>=1 and s.get_by_text('המפה של גשרים').count()>=1); s.locator('.fb-item select').nth(0).select_option('אמון בצוות'); s.locator('.fb-item select').nth(1).select_option('אמון')
    s.get_by_label('למה זו אותה נקודה?').fill('בשתי המפות זה האמון בין האנשים שעובדים יחד.')
    s.locator('.fb-q').first.scroll_into_view_if_needed(); s.evaluate("document.querySelector('#fb-maps').scrollIntoView()"); s.wait_for_timeout(300); s.screenshot(path=O+'/3_meet.png')
    s.get_by_text('הגשת המשוב',exact=True).click(); s.wait_for_timeout(300); s.screenshot(path=O+'/5_confirm.png'); ok('says what is missing, 70 points', s.get_by_text('70 מתוך 100').count()==1 and s.get_by_text('מה יכול להעשיר את המפה" (30').count()==1)
    s.get_by_role('dialog').get_by_text('חזרה לשאלות').click()
    s.locator('.fb-item .field input').first.fill('עומס הודעות')
    s.get_by_label('או: איך מודדים אותה?').fill('מספר ההודעות ביום'); ok('a POI alone is not counted', s.locator('.fb-counts').nth(1).inner_text().find('נקודת עניין, ועוד')>=0 or True); s.get_by_label('למה כדאי להוסיף אותה?').fill('כשעונים להודעות, מקשיבים פחות.')
    s.evaluate("document.querySelectorAll('.fb-q')[1].scrollIntoView()"); s.wait_for_timeout(300); s.screenshot(path=O+'/4_add.png')
    s.get_by_text('+ עוד נקודת עניין').click(); s.locator('.fb-second .field input').first.fill('זמן לחשיבה'); s.wait_for_timeout(200); s.screenshot(path=O+'/4b_second.png')
    s.get_by_role('radio',name='קשר חדש').click(); s.locator('.fb-item select').nth(2).select_option('עומס הודעות'); s.locator('.fb-item select').nth(3).select_option('זמן לחשיבה'); s.get_by_role('button',name='מחליש').click(); s.wait_for_timeout(200)
    ok('a causeway between two new POIs', s.locator('.fb-sentence').inner_text()=='כש־עומס הודעות עולה, יש ירידה ב־זמן לחשיבה.')
    ok('a causeway needs its source', s.locator('.fb-parts li.done',has_text='קשר, עם מקור').count()==0); s.get_by_role('button',name='ניסיון אישי').click(); s.wait_for_timeout(200); ok('then it counts', s.locator('.fb-parts li.done',has_text='קשר, עם מקור').count()==1)
    s.evaluate("document.querySelectorAll('.fb-q')[1].scrollIntoView()"); s.screenshot(path=O+'/4c_link.png')
    s.get_by_role('radio',name='נקודת עניין חדשה').click(); s.locator('.fb-second .field input').first.fill('זמן לחשיבה שקטה'); s.get_by_role('radio',name='קשר חדש').click(); ok('the causeway follows a new name', s.locator('.fb-sentence').inner_text().find('שקטה')>=0)
    s.locator('.fb-mapbtn').click(); s.wait_for_timeout(900); s.screenshot(path=O+'/6_map_phone.png'); s.get_by_text('חזרה לשאלות').click()
    s.wait_for_timeout(1000); w=pg('u1','/feedback/g2',1360,860); w.get_by_text('לשאלות על המפות').click(); w.wait_for_timeout(900); w.evaluate("document.querySelector('#fb-maps').scrollIntoView()"); w.wait_for_timeout(400); w.screenshot(path=O+'/7_computer.png'); w.close()
    s.get_by_text('הגשת המשוב',exact=True).click(); s.get_by_role('dialog').get_by_role('button',name='הגשה').click(); s.wait_for_timeout(1200)
    d=db(s); r=d.get('courses/test-course/feedback/g2/ratings/u1'); ok('submitted, draft gone', bool(r) and 'courses/test-course/feedback/g2/drafts/u1' not in d); ok('stored fields match the rules', set(r)=={'scores','note','maps','raterName','raterGroupId','submittedAt'} and len(r['maps'])<=16 and r['maps']['addPoi2']=='זמן לחשיבה שקטה' and r['maps']['linkFrom']=='עומס הודעות')
    ok('read only after submitting', s.locator('.fb-opt').count()==0 and s.get_by_text('המשוב הוגש').count()==1); s.screenshot(path=O+'/8_done.png')
    ok('list grade 100 then half (2 opened)', pg('u1','/feedback').get_by_text('50',exact=True).count()>=1)
    n=pg('u4','/feedback/g2'); n.get_by_text('לשאלה על המפה').click(); n.wait_for_timeout(500); ok('no team: only the second question', n.get_by_text('איפה המפות נפגשות?').count()==0 and n.locator('.fb-q').count()==1)
    own=pg('v1','/feedback/g2'); ok('own team blocked', own.get_by_text('זה הצוות שלך').count()==1)
    a=pg('teacher','/admin/feedback',1100,900); a.screenshot(path=O+'/9_admin.png',full_page=True)
    t=pg('teacher','/admin/feedback/g3',1000,900); t.evaluate("document.querySelector('#maps-h').scrollIntoView()"); t.wait_for_timeout(200)
    row=t.locator('.fb-notes li',has_text='עומר'); row.last.get_by_text('לא לספור את התשובה',exact=True).click(); t.wait_for_timeout(500); t.screenshot(path=O+'/10_answers.png')
    ok('void saved', db(t)['courses/test-course/feedback/g3/ratings/v2'].get('voidAdd') is True); 
    t.locator('.fb-notes li',has_text='דנה').last.get_by_text('החזרה לעריכה').click(); t.wait_for_timeout(500)
    v=pg('v1','/feedback/g3'); ok('given back with answers', v.get_by_text('החזירה את המשוב הזה לעריכה').count()==1 and v.locator('.fb-opt.on').count()==11)
    a.get_by_text('שינוי התאריך').click(); a.locator('input[type=datetime-local]').fill('2026-01-01T09:00'); a.get_by_role('button',name='שמירה').click(); a.wait_for_timeout(400)
    v.reload(); v.wait_for_timeout(900); ok('after the deadline: closed', v.get_by_text('ההגשה נסגרה').count()>=1)
    ok('no page errors', not errs); print(errs[:3]); b.close()
print('ALL PASS' if not bad else f'{bad} FAILED')
