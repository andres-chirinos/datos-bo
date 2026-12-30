.PHONY: catalog catalog-local shells dev build build-local test test-python test-e2e

ODKN_PYTHON ?= $(shell if [ -x .venv/bin/python ]; then echo .venv/bin/python; else echo python3; fi)
BASE_PATH ?= /datos-bo

catalog-local:
	$(ODKN_PYTHON) scripts/build_catalog.py --local-only --min-trust discovery --max-tlp TLP:GREEN --acknowledge-static-exposure
	$(ODKN_PYTHON) scripts/build_usage_and_volume_metrics.py --public-dir web/public

catalog:
	$(ODKN_PYTHON) scripts/build_catalog.py --min-trust discovery --max-tlp TLP:GREEN --acknowledge-static-exposure
	$(ODKN_PYTHON) scripts/build_usage_and_volume_metrics.py --public-dir web/public

dev: catalog-local
	npm --prefix web run dev

build: catalog
	norm_base="$${BASE_PATH%/}"; \
	VITE_BASE_PATH="$${norm_base}/" npm --prefix web run build && \
	$(ODKN_PYTHON) scripts/generate_static_shells.py --public-dir web/public --dist-dir web/dist --base-path "$${norm_base:-/}"

build-local: catalog-local
	norm_base="$${BASE_PATH%/}"; \
	VITE_BASE_PATH="$${norm_base}/" npm --prefix web run build && \
	$(ODKN_PYTHON) scripts/generate_static_shells.py --public-dir web/public --dist-dir web/dist --base-path "$${norm_base:-/}"

shells:
	norm_base="$${BASE_PATH%/}"; \
	$(ODKN_PYTHON) scripts/generate_static_shells.py --public-dir web/public --dist-dir web/dist --base-path "$${norm_base:-/}"

test-python:
	$(ODKN_PYTHON) -m pytest packages/datos-bo/tests scripts/tests -q

test: test-python
	npm --prefix web run test

test-e2e:
	PLAYWRIGHT_HTML_OPEN=never bash e2e/run_e2e.sh
