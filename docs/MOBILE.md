# Mobile apps (Capacitor)

Status: the **Android** app builds (debug APK), but it **hasn't been run on a phone or emulator yet**. iOS is not set up yet (it needs a Mac with Xcode, or a cloud Mac). Last updated 2026-10-25.

## How it works
The phone app **is** the web app: Capacitor wraps the built site (`dist/`) in a native shell, with the page running in the system WebView. So:
- The **web version stays the main testing tool**: `npm run dev` on the laptop behaves like the app.
- Every feature works in both, except a few browser features the Android WebView lacks. Those use the phone's own engines through plugins (`src/platform/native.ts`):

| Feature | Web | Phone app |
|---|---|---|
| Coach's voice | browser speech synthesis | phone text-to-speech (`@capacitor-community/text-to-speech`) |
| Spoken commands | browser speech recognition | phone speech recognition (`@capacitor-community/speech-recognition`) |
| Screen stays on | Screen Wake Lock | `@capacitor-community/keep-awake` |
| Camera, pose model, everything else | same code | same code |

## Run it on Android
One-time: Android Studio with an emulator (Device Manager → create a phone), or a phone with **USB debugging** on (Settings → About → tap Build number 7 times → Developer options → USB debugging).

1. `npm run android:sync` builds the site and copies it into the Android project. Run it after every change.
2. `npm run android:open` opens the project in Android Studio. Pick the emulator or your phone and press **Run** ▶.
   - Or, without Android Studio's window: `npm run android:run`.
3. **Emulator camera:** in Device Manager → edit the device → Advanced → set the **back camera to "Webcam0"** to use the laptop's webcam (the coach uses the back camera by default; the session page can switch).
4. **Debugging:** with the app open, go to `chrome://inspect` in desktop Chrome to see the app's page, console and network (enabled in `capacitor.config.ts`).
5. Allow the camera (and microphone, for spoken commands) when the app asks.

The debug APK lands in `android/app/build/outputs/apk/debug/app-debug.apk`. You can copy it to an Android phone and install it there (allow "install unknown apps"). Free; no store account needed.

## Known gaps to check on a real phone
- **Speed:** two pose models run at once during test throws. Watch the "live tracking poses/s" line and the phone's heat over a full session.
- **Memory:** the frame buffer is ≈ 140 MB at 60 fps (see GUIDED-SESSION.md).
- **Spoken commands:** Android's recognizer listens for one phrase at a time and is restarted after each. Some phones play a short tone each time.
- **Voice timing:** the phone's speech engine doesn't report when it starts talking, so coached-step calls use a fixed 250 ms delay estimate.
- **Icons and splash** are Capacitor's defaults. Replace them before sharing widely.
- **`appId`** is `com.discgolfcompanion.app` (`capacitor.config.ts`). Change it **before** the first store upload, never after.

## Later
- **iOS:** `npx cap add ios` on a Mac with Xcode (or a cloud Mac service), then the same flow. iOS WebView *does* have speech synthesis; the plugins still work there.
- **High-fps camera (#22):** a native camera plugin for 120–240 fps test throws.
- **Stores:** Google Play $25 one-time, Apple $99/year.
