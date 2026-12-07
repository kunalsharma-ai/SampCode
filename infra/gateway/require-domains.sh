#!/bin/sh
# Stops the gateway with a clear message when environment/samp-code.env lacks a domain.
set -e
for v in STUDIO_DOMAIN RUNTIME_DOMAIN CAPI_DOMAIN; do
  eval "value=\${$v:-}"
  if [ -z "$value" ]; then
    echo "samp-code: set $v in environment/samp-code.env" >&2
    exit 1
  fi
done
