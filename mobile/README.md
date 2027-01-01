# Wall on a phone

Two native apps, Swift and Kotlin, each with the platform's own code only. They hold the whole of Wall: walls open and change
without a network and meet the other devices later.

## The same walls everywhere

What decides how a wall looks and syncs is written three times: in `web/src`, in `ios/WallCore` and in
`android/app/src/main/java/app/opentodo/wall/core`. So that they never part, `web/src/contract.test.ts` writes what the web app
answers (lines of text, sizes, tidying, the page, finding, merging changes) into `contract/wall.json`, and the tests of both apps
must answer the same. After changing one of those in the web app:

```sh
cd web && UPDATE=1 npx vitest run src/contract.test.ts
```

and bring the change to both engines: their tests say where they differ.

Around the engine, on both: `BoardView` is the wall by touch (drawn by hand, moved by the graphics chip), `Painter` draws the
cards, `Desk` is what one does on a wall, `Outbox` sends what was kept while the app is closed, with a key that only adds
(`internal/server/phone.go`). The typeface is the web app's (`fonts/`, its licence beside it).

## iPhone and iPad (`ios`)

iOS 17 or later, Apple's frameworks only. Ids: `app.open-todo.wall`, `.widget`, `.share`, and the App Group
`group.app.open-todo.wall`. XcodeGen writes the project from `project.yml`: `brew install xcodegen`, then `make ios` on a Mac,
which runs the tests and a walk through the screens in a simulator, with real servers. `LOOK=dark` and `SIM="iPhone 17"` choose
how; the pictures go to `ios/build/shots`. CI does the same and keeps them as `ios`.

`WallCore` builds on Linux too: `scripts/try-phones.sh ios` runs its tests against a real server.

English texts are the keys; the Italian ones are in `ios/Shared/it.lproj`.

## Android (`android`)

Android 8 or later, Jetpack Compose and AndroidX only. Id `app.opentodo.wall` (`.debug` beside it for debug builds). `make android`
needs JDK 21 and the Android SDK (`platforms;android-36`, `build-tools;36.0.0`): tests, a walk through the screens without a
phone, lint, and the builds. `SHOTS=<folder>` keeps pictures of the screens, and `LOOK=it-w411dp-h891dp-night-440dpi` is another
phone. CI keeps them, with `app-debug.apk`, as `android`. The version comes from `OTW_VERSION`.

Robolectric (MIT) draws the screens in the tests; it is in no build of the app.
