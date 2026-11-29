import { useState, type FormEvent } from 'react';
import { useSession } from '../session';
import { TopBar } from '../ui';

/** Israeli ID check digit (Luhn-style). Accepts 5–9 digits; shorter numbers get leading zeros. */
export function validIsraeliId(raw: string) {
  const d = raw.replace(/\D/g, '');
  if (d.length < 5 || d.length > 9) return null;
  const id = d.padStart(9, '0');
  let sum = 0;
  for (let i = 0; i < 9; i++) { let x = Number(id[i]) * ((i % 2) + 1); if (x > 9) x -= 9; sum += x; }
  return sum % 10 === 0 ? id : null;
}

/** "הפרטים שלי": full name (shown to the group) and ID number (only the instructor sees it). */
export function Details({ firstTime = false }: { firstTime?: boolean }) {
  const { member, idNumber, saveDetails } = useSession();
  const [name, setName] = useState(member?.name || '');
  const [id, setId] = useState(idNumber || '');
  const [err, setErr] = useState<{ field: 'name' | 'id'; text: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().replace(/\s+/g, ' ');
    if (n.split(' ').length < 2) { setErr({ field: 'name', text: 'חסר שם מלא: שם פרטי ושם משפחה.' }); document.getElementById('d-name')?.focus(); return; }
    if (n.length > 60) { setErr({ field: 'name', text: 'השם ארוך מדי: עד 60 תווים.' }); document.getElementById('d-name')?.focus(); return; }
    if (!id.trim()) { setErr({ field: 'id', text: 'חסר מספר תעודת זהות.' }); document.getElementById('d-id')?.focus(); return; }
    const ok = validIsraeliId(id);
    if (!ok) { setErr({ field: 'id', text: 'מספר תעודת הזהות לא תקין. כדאי לבדוק שוב, כולל ספרת הביקורת.' }); document.getElementById('d-id')?.focus(); return; }
    setErr(null); setBusy(true);
    try { await saveDetails(n, ok); setSaved(true); if (!firstTime) setTimeout(() => setSaved(false), 2500); }
    catch { setErr({ field: 'id', text: 'השמירה לא הצליחה. אפשר לנסות שוב.' }); }
    finally { setBusy(false); }
  };

  return (
    <>
      <TopBar minimal={firstTime} />
      <main className="page narrow">
        <h1>{firstTime ? 'עוד רגע מתחילים: הפרטים שלך' : 'הפרטים שלי'}</h1>
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <label className="field" htmlFor="d-name">שם מלא
            <input id="d-name" dir="auto" autoComplete="name" value={name} maxLength={60} aria-invalid={err?.field === 'name'} aria-describedby="d-name-hint d-name-err"
              onChange={(e) => { setName(e.target.value); if (err?.field === 'name') setErr(null); }} />
            <span className="hint" id="d-name-hint">כך השם יופיע בקבוצה ובתור.</span>
            {err?.field === 'name' && <span className="error" id="d-name-err" role="alert">{err.text}</span>}
          </label>
          <label className="field" htmlFor="d-id">מספר תעודת זהות
            <input id="d-id" dir="ltr" inputMode="numeric" autoComplete="off" value={id} maxLength={9} aria-invalid={err?.field === 'id'} aria-describedby="d-id-hint d-id-err"
              style={{ textAlign: 'right' }} onChange={(e) => { setId(e.target.value.replace(/\D/g, '')); if (err?.field === 'id') setErr(null); }} />
            <span className="hint" id="d-id-hint">9 ספרות, כולל ספרת הביקורת. רק המרצה רואה את המספר, כדי לזהות אותך בעבודה מול המכללה.</span>
            {err?.field === 'id' && <span className="error" id="d-id-err" role="alert">{err.text}</span>}
          </label>
          <div className="row">
            <button className="btn" type="submit" disabled={busy}>{firstTime ? 'שמירה והמשך' : 'שמירה'}</button>
            {saved && !firstTime && <span className="status-line" role="status"><span className="dot" />נשמר</span>}
          </div>
        </form>
      </main>
    </>
  );
}
