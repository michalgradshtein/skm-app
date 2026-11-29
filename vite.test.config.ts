import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
// Test build: same app, Firebase replaced by an in-memory stand-in (test/mock). Never deployed.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: [
    { find: /^firebase\/app$/, replacement: path.resolve(__dirname, 'test/mock/app.ts') },
    { find: /^firebase\/auth$/, replacement: path.resolve(__dirname, 'test/mock/auth.ts') },
    { find: /^firebase\/firestore$/, replacement: path.resolve(__dirname, 'test/mock/firestore.ts') },
    { find: /^firebase\/database$/, replacement: path.resolve(__dirname, 'test/mock/database.ts') },
  ] },
  define: { 'import.meta.env.VITE_COURSE_ID': '"test-course"', 'import.meta.env.VITE_INSTRUCTOR_EMAIL': '"michal.gradshtein@gmail.com"' },
  build: { outDir: 'test/dist' },
});
