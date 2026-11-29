# Tests (not shipped)

`vite.test.config.ts` builds the same app with Firebase replaced by an in-memory stand-in (`test/mock`),
filled with test data (`test/a11y/seed.js`: one course, group 1 with three students, a small map with two loops and a fog causeway).

```
npx vite build --config vite.test.config.ts
npx vite preview --config vite.test.config.ts --port 4173 &
python3 test/a11y/run.py          # needs Playwright + Chrome, and axe-core in /tmp/axe
```

`?as=u1` (u2, u3, u4 without a group, teacher) picks the signed-in test user.
The accessibility check runs axe-core (WCAG 2.1 A/AA) on every screen, records what a screen reader receives
(the accessibility tree), and walks the keyboard path through a turn, the legend, a help card and a vote.
Results: /tmp/a11y_out.json.
