#!/bin/bash
# One backup now, then one every BACKUP_INTERVAL_HOURS (default 24). A failed backup is logged and
# tried again at the next interval.
set -uo pipefail
hours="${BACKUP_INTERVAL_HOURS:-24}"
while true; do
  /scripts/backup.sh /backups || echo "backup failed"
  sleep $((hours * 3600))
done
