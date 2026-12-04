# Database backups for samp-intel-ai: mongodump every BACKUP_INTERVAL_HOURS into /backups.
FROM mongo:8.0
COPY scripts/backup.sh scripts/restore.sh scripts/db-url.sh /scripts/
COPY backup/loop.sh /usr/local/bin/backup-loop.sh
RUN chmod 755 /scripts/*.sh /usr/local/bin/backup-loop.sh
ENTRYPOINT []
CMD ["/usr/local/bin/backup-loop.sh"]
