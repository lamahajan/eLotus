// =====================================================================
//  EduNest Parent + Teacher web apps: SCHOOL SETTINGS (only this file)
// =====================================================================
// Firebase console > Project settings > General > "Your apps" > Web app (</>)
// Copy the 4 values from "firebaseConfig" below. Same Firebase project as EduNest
// (Setup > School Setup > Cloud Sync > Parent App).
// While apiKey is empty the apps open in DEMO mode with sample data.
window.EDUNEST = {
    firebase: {
    apiKey: 'AIzaSyDIcvczaSADZZNIOdxWLfVgl7zVLXB2km0',
    authDomain: 'edunest-60b0e.firebaseapp.com',
    projectId: 'edunest-60b0e',
    appId: '1:634531246952:web:6fe8c390e02204e88e5cdd',
    // Exam marks in the Realtime Database instead of Firestore (no read limit): create it in Firebase console > Realtime Database, publish database.rules.json,
    // then remove the two slashes below and paste its address. Same address in EduNest (Setup > School Setup > Parent App > this project's web config: add databaseURL).
    // databaseURL: 'https://edunest-60b0e-default-rtdb.asia-southeast1.firebasedatabase.app',
  },
  firebaseMore: [],
  // Homework photos: the address of the school's photo worker (Cloudflare R2, see r2-worker/). '' = no photo button in the Teacher App.
  imageUpload: { url: '' },        // e.g. { url: 'https://edunest-homework-photos.your-name.workers.dev' }
  schoolName: 'Lotus International School',   // shown on the login screens
  appName: 'Lotus EduNest',                   // official app branding
  themeColor: '#59164C',   // Teacher App colour (plum); the whole app is coloured from it (Material You)
  parentThemeColor: '#0B57D0',   // Parent App colour (blue)
  // School logo files (folder 'school'). Leave '' to show a plain icon instead.
  logo: 'school/logo.webp',                 // round logo: login screens, app chooser
  logoName: 'school/logo-name.webp',        // logo with school name: app chooser (light mode)
  logoNameDark: 'school/logo-name-dark.webp', // same with white letters (dark mode)
};
