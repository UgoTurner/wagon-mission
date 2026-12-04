.PHONY: help install dev debug build preview test

help:
	@echo "make install  Install dependencies"
	@echo "make dev      Start the dev server"
	@echo "make debug    Start the dev server and open the game with ?debug"
	@echo "make build    Build for production"
	@echo "make preview  Serve the production build"
	@echo "make test     Run the tests"

# Reinstall only when the lockfile changes.
node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

install: node_modules

dev: node_modules
	npm run dev

debug: node_modules
	npm run dev -- --open /?debug

build: node_modules
	npm run build

preview: build
	npm run preview

test: node_modules
	npm test
