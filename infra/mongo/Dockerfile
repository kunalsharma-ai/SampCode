# MongoDB for samp-intel-ai: the official image plus the app user script and the replica set key file.
FROM mongo:8.0
# mongod 8.0 will not start on Linux 6.19+/7.x kernels otherwise (SERVER-121912).
ENV GLIBC_TUNABLES=glibc.pthread.rseq=1
COPY mongo/create-app-user.sh /docker-entrypoint-initdb.d/create-app-user.sh
COPY mongo/keyfile-entrypoint.sh /usr/local/bin/keyfile-entrypoint.sh
RUN chmod 755 /usr/local/bin/keyfile-entrypoint.sh /docker-entrypoint-initdb.d/create-app-user.sh
ENTRYPOINT ["keyfile-entrypoint.sh"]
CMD ["mongod"]
