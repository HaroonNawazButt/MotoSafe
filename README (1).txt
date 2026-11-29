MotoSafe - Shared Bottom Navigation Integration
================================================

This package prepares a consistent five-tab navigation for the Habib version.

Files to copy into the project:
- components/BottomNav.jsx        -> create this new file
- app/dashboard.jsx               -> replace existing file
- app/navigation-page.jsx         -> replace existing file
- app/history.jsx                 -> replace existing file
- app/contacts.jsx                -> replace existing file
- app/settings-page.jsx           -> replace existing file
- app/voice-assistant.jsx         -> add this new file (from the earlier voice integration)

Navigation order:
1. Dashboard
2. Assistant
3. Navigation
4. History
5. Contacts

Settings is intentionally not a bottom tab. It remains available from the gear
button in the Dashboard header. The Settings page's existing controls and Logout
button are retained; only its old bottom navigation is removed.

Implementation notes:
- All five tab screens, including Assistant, use the same reusable
  components/BottomNav.jsx.
- Tab selection is screen-specific and uses Expo Router route replacement to
  avoid stacking duplicate tab screens.
- Existing page content, map/navigation logic, ride history, emergency contacts,
  settings modals and logout behavior are retained.
- Assistant is the displayed tab label; its route remains /voice-assistant.

Apply the files at the paths above, then run:
  npx expo install --check
  npx expo-doctor
  npx expo start -c

Then test tab switching and verify that content is not hidden behind the bar on
an Android device. These prepared files have passed TypeScript JSX transpilation and source-level structural
checks only; they have not been installed into your local Windows repository or
runtime-tested on a phone.
