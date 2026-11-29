import { useSession } from '../session';
import { Dialog, Mark, TopBar } from '../ui';

const DECO = (
  <svg width="360" height="300" viewBox="0 0 360 300" aria-hidden="true" style={{ position: 'absolute', left: 0, bottom: 0 }}>
    <g stroke="#E4D9CC" strokeWidth="1" fill="none"><path d="M40 250 L120 170 L210 220 L40 250" /><path d="M120 170 L150 80 L260 120 L210 220" /><path d="M260 120 L330 60" /></g>
    <g fill="#E4D9CC"><circle cx="40" cy="250" r="5" /><circle cx="210" cy="220" r="5" /><circle cx="150" cy="80" r="5" /><circle cx="260" cy="120" r="5" /><circle cx="330" cy="60" r="5" /></g>
    <circle cx="120" cy="170" r="5" fill="#CAA16C" />
  </svg>
);

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TopBar minimal />
      <main className="center-screen" style={{ position: 'relative', overflow: 'hidden' }}>
        {DECO}
        <section className="card" style={{ position: 'relative', maxWidth: 440, width: '100%', padding: '48px 40px', alignItems: 'center', textAlign: 'center', gap: 18 }}>
          <Mark size={56} />
          {children}
        </section>
      </main>
    </>
  );
}

/** S1 · כניסה */
export function SignIn() {
  const { signIn, signInError, popupBlocked } = useSession();
  return (
    <Frame>
      <h1 style={{ fontSize: 36 }}>מיפוי ידע אסטרטגי</h1>
      <span className="gold-rule" />
      <p className="muted" style={{ fontSize: 15 }}>השלכות הבינה המלאכותית על תקשורת בארגונים</p>
      <p style={{ fontSize: 17 }}>ממפים יחד, בקבוצה, איך הבינה המלאכותית משנה את התקשורת בארגונים.</p>
      <button className="btn block" style={{ minHeight: 52, fontSize: 17 }} onClick={signIn}>כניסה עם חשבון גוגל</button>
      {popupBlocked && <p className="muted" role="status">החלון של גוגל לא נפתח. ממשיכים בעמוד מלא…</p>}
      {signInError && <p className="error" role="alert">{signInError}</p>}
    </Frame>
  );
}

export function Message({ text }: { text: string }) {
  const { logOut } = useSession();
  return (
    <Frame>
      <p style={{ fontSize: 17 }}>{text}</p>
      <button className="btn quiet" onClick={logOut}>יציאה</button>
    </Frame>
  );
}

/** First sign-in: privacy notice, in Michal's voice (copy deck S1). */
export function Privacy() {
  const { ackPrivacy } = useSession();
  return (
    <>
      <TopBar minimal />
      <Dialog title={<span style={{ color: 'var(--purple)', fontWeight: 600, fontSize: 26 }}>לפני שמתחילים: מה נשמר כאן</span>} labelId="privacy-title">
          <span className="gold-rule" />
          <p>אני שומרת את השם המלא והמייל שלך, כדי שהשם שלך יופיע בקבוצה ובתור. בצעד הבא אבקש גם מספר תעודת זהות, כדי שאוכל לזהות אותך בעבודה מול המכללה. את המספר הזה רואה רק אני.</p>
          <p>האזור האישי שלך גלוי רק לך ולי. המפה הקבוצתית גלויה לכל הקבוצה ולי.</p>
          <p>בהצבעות, רואים רק כמה קולות קיבלה כל אפשרות. מי הצביע מה, אף אחד לא רואה, גם לא אני.</p>
          <p>בהמשך הקורס, כל קבוצה תקבל דוח ניתוח של המפה שלה. בדוח יש סיכום קצר שנכתב בעזרת בינה מלאכותית, על סמך המפה בלבד, בלי שמות.</p>
          <p>בסוף הקורס, ב־10 בינואר 2027, הגישה נסגרת. המפות והדוחות נשמרים אצלי בארכיון, בלי שמות ובלי מספרי זהות.</p>
          <p>שאלות? אפשר לכתוב לי.</p>
          <button className="btn" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={ackPrivacy}>הבנתי, אפשר להתחיל</button>
      </Dialog>
    </>
  );
}
