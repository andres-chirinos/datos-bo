.PHONY: catalog catalog-local dev build test

ODKN_PYTHON ?= python3

catalog-local:
	$(ODKN_PYTHON) scripts/build_catalog.py --local-only

catalog:
	$(ODKN_PYTHON) scripts/build_catalog.py

dev: catalog-local
	npm --prefix web run dev

build: catalog-local
	npm --prefix web run build

test:
	npm --prefix web run test
