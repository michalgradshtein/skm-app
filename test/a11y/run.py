"""Accessibility check of the SKM app (test build with stand-in data).
axe-core (WCAG 2.1 A/AA rules) on every screen, what a screen reader receives (accessibility tree),
and the keyboard path through a turn and a vote. Usage: python3 run.py [base_url]"""
import json, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173'
AXE = open('/tmp/axe/node_modules/axe-core/axe.min.js').read()
SEED = open(__file__.replace('run.py', 'seed.js')).read()
INIT = SEED + "\nif (!localStorage.getItem('skm-mockdb')) window.__seed();"
out = {'axe': {}, 'tree': {}, 'keys': {}, 'notes': []}

def axe(page, name):
    page.add_script_tag(content=AXE)
    r = page.evaluate("""async () => { const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice'] });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, where: v.nodes.slice(0,4).map(n => n.target.join(' ') + ' :: ' + (n.failureSummary||'').split('\\n').slice(1,2).join('') ) })) }""")
    out['axe'][name] = r

def tree(page, name, sel='body'):
    try: out['tree'][name] = page.locator(sel).first.aria_snapshot()
    except Exception as e: out['tree'][name] = f'ERR {e}'

def tabs(page, name, n=30):
    seq = []
    for _ in range(n):
        page.keyboard.press('Tab')
        seq.append(page.evaluate("""() => { const e = document.activeElement; if (!e) return '';
          const role = e.getAttribute('role') || e.tagName.toLowerCase();
          const nm = (e.getAttribute('aria-label') || e.innerText || e.value || e.getAttribute('placeholder') || '').trim().replace(/\\s+/g,' ').slice(0,60);
          return role + ': ' + nm + (e.getAttribute('aria-pressed') ? ' [pressed=' + e.getAttribute('aria-pressed') + ']' : '') + (e.disabled ? ' [disabled]' : ''); }"""))
    out['keys'][name] = seq

def go(ctx, path, who):
    p = ctx.new_page(); p.goto(f'{BASE}{path}?as={who}'); p.wait_for_timeout(900); return p

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1024, 'height': 650}, locale='he-IL')
    ctx.add_init_script(INIT)
    # student screens
    for path, name in [('/group', 'group page'), ('/me', 'my zone'), ('/me/poi/z_new', 'poi edit (with note)'), ('/me/causeway/new', 'causeway edit')]:
        p = go(ctx, path, 'u1'); axe(p, name); tree(p, name, 'main'); p.close()
    p = go(ctx, '/groups', 'u4'); axe(p, 'groups board'); tree(p, 'groups board', 'main'); p.close()
    # map, my turn
    p = go(ctx, '/map', 'u1')
    axe(p, 'map: my turn'); tree(p, 'map: side panel', '#panel'); tabs(p, 'map: tab order from top', 28)
    p.get_by_role('button', name='מקרא').first.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
    out['notes'].append('legend: focus inside dialog = ' + str(p.evaluate("() => !!document.activeElement.closest('[role=dialog]')")))
    tree(p, 'legend dialog', '[role=dialog]'); axe(p, 'legend open')
    p.keyboard.press('Escape'); p.wait_for_timeout(200)
    out['notes'].append('legend: closed by Escape = ' + str(p.evaluate("() => !document.querySelector('[role=dialog]')")) + '; focus back on = ' + p.evaluate("() => (document.activeElement.getAttribute('aria-label')||document.activeElement.innerText||'').slice(0,30)"))
    p.keyboard.press('Tab'); out['notes'].append('first Tab on map lands on = ' + p.evaluate("() => document.activeElement.innerText"))
    p.keyboard.press('Enter'); p.wait_for_timeout(300)
    out['notes'].append('skip link: list view shown = ' + str(p.evaluate("() => !!document.getElementById('list-view')")) + ', focus in list = ' + str(p.evaluate("() => document.activeElement.id === 'list-view'")))
    p.get_by_role('button', name='מפה', exact=True).first.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300); p.mouse.click(5, 300)
    p.get_by_role('button', name='רשימה', exact=True).first.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
    axe(p, 'map: list view'); tree(p, 'list view', 'main'); 
    p.get_by_role('button', name='מפה', exact=True).first.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
    # turn action by keyboard: + נקודת עניין
    btn = p.get_by_role('button', name='+ נקודת עניין', exact=False).first
    btn.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(400)
    tree(p, 'panel after "+ נקודת עניין"', '#panel'); axe(p, 'panel: add poi')
    p.get_by_role('button', name='+ קשר סיבתי', exact=False).first.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
    nb = p.get_by_role('button', name='+ קשר סיבתי חדש').first
    if nb.count(): nb.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
    tree(p, 'new causeway form', '#panel'); axe(p, 'panel: new causeway form')
    # help card from the form
    hl = p.get_by_role('button', name='על מה זה מבוסס?').first
    if hl.count():
        hl.focus(); p.keyboard.press('Enter'); p.wait_for_timeout(300)
        out['notes'].append('help card: focus inside = ' + str(p.evaluate("() => !!document.activeElement.closest('[role=dialog]')")))
        p.keyboard.press('Escape'); p.wait_for_timeout(200)
        out['notes'].append('help card: focus back on = ' + p.evaluate("() => (document.activeElement.getAttribute('aria-label')||document.activeElement.innerText||'').slice(0,40)"))
    p.close()
    # a vote: u2 proposed c7 (p5 -> p4), voting open; u1 votes by keyboard
    p = go(ctx, '/map', 'u1')
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('skm-mockdb')); const C='courses/test-course';
      db.docs[C+'/groups/g1/causeways/c7'] = { from:'p5', to:'p4', sign:'+', why:'תגובה מהירה נראית פחות אותנטית', proposerUid:'u2', proposerName:'איתי ברק', proposerEvidence:{kind:'personal'}, status:'voting', round:1, tally:{yes:0,no:0,undecided:0,personal:0,external:0,voters:2}, hasExternal:false };
      Object.assign(db.docs[C+'/groups/g1/play/state'], { currentUid:'u2', phase:'voting', causewayId:'c7', actionDone:true });
      localStorage.setItem('skm-mockdb', JSON.stringify(db)); }""")
    p.reload(); p.wait_for_timeout(1000)
    axe(p, 'vote form'); tree(p, 'vote form', '#panel')
    radio = p.get_by_role('radio', name='השתכנעתי', exact=True)
    radio.focus(); p.keyboard.press('Space'); p.wait_for_timeout(100)
    sel = p.locator('#vote-ev'); sel.focus(); sel.select_option('personal'); p.wait_for_timeout(100)
    p.get_by_role('button', name='שליחת ההצבעה').focus(); p.keyboard.press('Enter'); p.wait_for_timeout(600)
    out['notes'].append('vote by keyboard: status after send = ' + p.evaluate("() => [...document.querySelectorAll('[role=status]')].map(e=>e.innerText).join(' | ')"))
    out['notes'].append('live region text = ' + p.evaluate("() => [...document.querySelectorAll('[aria-live]')].map(e=>e.innerText.trim()).filter(Boolean).join(' | ')"))
    p.close()
    # instructor
    for path, name in [('/admin', 'admin'), ('/admin/live', 'live view'), ('/admin/zones', 'notes screen')]:
        p = go(ctx, path, 'teacher'); axe(p, name); tree(p, name, 'main'); p.close()
    b.close()
json.dump(out, open('/tmp/a11y_out.json', 'w'), ensure_ascii=False, indent=1)
print('done')
