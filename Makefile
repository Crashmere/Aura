GO := $(shell command -v go 2>/dev/null || echo $(HOME)/.goenv/shims/go)
.PHONY: build linux mac client-release
mac:
	bash apple/build-mac.sh
build:
	@if [ "$$(uname -s)" = Darwin ]; then $(MAKE) mac; fi
	npm --prefix web run build
	$(GO) build -trimpath -o bin/aura ./cmd/aura
linux:
	@if [ "$$(uname -s)" = Darwin ]; then $(MAKE) mac; fi
	npm --prefix web run build
	CGO_ENABLED=0 GOOS=linux GOARCH=amd64 $(GO) build -trimpath -o bin/aura-linux-amd64 ./cmd/aura
client-release:
	gh workflow run client-release.yml --repo Crashmere/Aura --ref main

DEPLOY := bash $(HOME)/agent-config/skills/server-operations/scripts/deploy.sh
.PHONY: deploy rollback portal nginx
deploy:
	$(DEPLOY) deploy
rollback:
	$(DEPLOY) rollback
portal:
	$(DEPLOY) portal
nginx:
	$(DEPLOY) nginx
