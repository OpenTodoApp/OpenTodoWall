# What CI runs. `make check` before every pull request.
.PHONY: check web server specs build app speed shots image android ios run

check: web server specs app

web:
	cd web && npm ci --no-fund --no-audit && npm run check && npm test

server:
	./scripts/check-go.sh

specs:
	OPENSPEC_TELEMETRY=0 npx --yes @fission-ai/openspec@1.14.0 validate --all --strict

build:
	cd web && npm run build
	CGO_ENABLED=0 go build -o opentodowall ./cmd/opentodowall

# Uses every feature of the built app in a browser, on a computer and on a phone, with and without a network. Needs
# Playwright and its Chromium: npm i -g playwright@$(cat .playwright-version) && playwright install chromium
# ENGINE=firefox or ENGINE=webkit (Safari's) uses that engine instead, once it is installed in the same way.
app: build
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/app.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/demo.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/family.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/guests.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/bring.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/touch.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/safe.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/keys.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/tray.mjs
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/heavy.mjs

# Moves and zooms a wall of 1,000 cards, on a computer and on a phone four times slower. Not in CI: its runners share
# their processors, so a time measured there means little.
speed: build
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/e2e/speed.mjs

# Takes the pictures of the readme again, docs/images (see the script for the one with OpenTodo and Read).
shots: build
	PLAYWRIGHT="$${PLAYWRIGHT:-$$(npm root -g)/playwright}" node scripts/readme-shots.mjs

image:
	docker build -t opentodowall .
	./scripts/check-image.sh opentodowall

# The Android app: its engine and every screen against real servers, lint, and both builds. Needs JDK 21 and the Android SDK.
android:
	./scripts/try-phones.sh android
	cd mobile/android && ./gradlew --console=plain :app:lintDebug :app:assembleDebug :app:assembleRelease

# The iPhone app in a simulator, the same way. Needs a Mac with Xcode, XcodeGen and Go.
ios:
	./scripts/ios.sh

# The built app on http://localhost:8080, with its data in ./.data.
run: build
	OTW_DATA_DIR=.data OTW_PUBLIC_URL=http://localhost:8080 ./opentodowall
