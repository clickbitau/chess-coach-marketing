FROM node:22-alpine
WORKDIR /site
COPY . .
RUN chmod -R a+rX /site && mkdir -p /data
# server.mjs starts as root only to take over the /data volume, then runs as the "node" user (1000).
ENV DATA_DIR=/data PORT=8080 RUN_AS_UID=1000
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
