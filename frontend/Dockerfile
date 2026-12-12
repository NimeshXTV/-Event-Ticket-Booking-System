# Production image: the compiled React app served by Nginx, which also proxies /api to the backend.
# Build on a workstation, from the repository root:
#   docker build --platform linux/amd64 --build-context nginx=deploy/nginx -t eventbook-frontend:<git-sha> frontend
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build \
    && node -e "const h=require('fs').readFileSync('dist/index.html','utf8');const s=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)];if(s.length!==1)throw new Error('expected exactly one inline script, found '+s.length);process.stdout.write('sha256-'+require('crypto').createHash('sha256').update(s[0][1]).digest('base64'))" > /app/csp-script-hash

FROM nginx:1.30-alpine
RUN rm /etc/nginx/conf.d/default.conf /usr/share/nginx/html/* && mkdir -p /etc/nginx/eventbook /var/www/acme
COPY --from=nginx nginx.conf /etc/nginx/nginx.conf
COPY --from=nginx bootstrap.conf.template app.conf.template proxy.conf security-headers.conf /etc/nginx/eventbook/
COPY --from=nginx --chmod=0755 eventbook-nginx.sh /usr/local/bin/eventbook-nginx
COPY --from=build /app/csp-script-hash /tmp/csp-script-hash
RUN sed -i "s|__CSP_SCRIPT_HASH__|$(cat /tmp/csp-script-hash)|" /etc/nginx/eventbook/security-headers.conf \
    && ! grep -q __CSP_SCRIPT_HASH__ /etc/nginx/eventbook/security-headers.conf && rm /tmp/csp-script-hash
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80 443
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/eventbook-nginx"]
