#!/bin/sh
set -eu

DS_DIR="/opt/cloudbeaver/workspace/GlobalConfiguration/.dbeaver"
DS_FILE="$DS_DIR/data-sources.json"

mkdir -p "$DS_DIR"

if [ ! -f "$DS_FILE" ]; then
  awk 'BEGIN {
    u = ENVIRON["POSTGRES_USER"]; if (u == "") u = "disha"
    p = ENVIRON["POSTGRES_PASSWORD"]; if (p == "") p = "disha"
    d = ENVIRON["POSTGRES_DB"]; if (d == "") d = "disha_induction"
    print "{"
    print "  \"folders\": {},"
    print "  \"connections\": {"
    print "    \"disha-postgres\": {"
    print "      \"provider\": \"postgresql\","
    print "      \"driver\": \"postgres-jdbc\","
    print "      \"name\": \"DISHA Postgres\","
    print "      \"save-password\": true,"
    print "      \"configuration\": {"
    printf "        \"host\": \"db\",\n"
    printf "        \"port\": \"5432\",\n"
    printf "        \"database\": \"%s\",\n", esc(d)
    printf "        \"url\": \"jdbc:postgresql://db:5432/%s\",\n", esc(d)
    print "        \"configurationType\": \"MANUAL\","
    print "        \"type\": \"dev\","
    print "        \"closeIdleConnection\": true,"
    print "        \"auth-model\": \"native\","
    print "        \"auth-properties\": {"
    printf "          \"userName\": \"%s\",\n", esc(u)
    printf "          \"password\": \"%s\"\n", esc(p)
    print "        },"
    print "        \"bootstrap\": {"
    print "          \"autocommit\": true"
    print "        }"
    print "      }"
    print "    }"
    print "  }"
    print "}"
  }
  function esc(s) {
    gsub(/\\/, "\\\\", s)
    gsub(/"/, "\\\"", s)
    gsub(/\n/, "\\n", s)
    gsub(/\r/, "\\r", s)
    gsub(/\t/, "\\t", s)
    return s
  }' > "$DS_FILE"
fi

if [ -x /opt/cloudbeaver/run-server.sh ]; then
  exec /opt/cloudbeaver/run-server.sh
fi

if [ -x /opt/cloudbeaver/launch-product.sh ]; then
  exec /opt/cloudbeaver/launch-product.sh
fi

exec "$@"
