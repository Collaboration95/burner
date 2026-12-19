# The Burner computer: VS Code in the browser (code-server) + Node + bait + watcher.
# Used as-is by both drivers: `docker build` locally, Image.fromDockerfile() for the Daytona snapshot.
FROM codercom/code-server:latest

USER root
# Node 22 for `npm install` / `npm start` on the take-home; procps/iproute2 for the watcher's debugging.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git procps iproute2 \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
 && apt-get install -y --no-install-recommends nodejs \
 && rm -rf /var/lib/apt/lists/*

COPY burner/ /opt/burner/
RUN chmod +x /opt/burner/*.sh \
 && touch /etc/burner-sandbox \
 && mkdir -p /tmp/burner && chmod 1777 /tmp/burner

USER coder
WORKDIR /home/coder
ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["sleep", "infinity"]
