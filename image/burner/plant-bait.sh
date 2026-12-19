#!/usr/bin/env bash
# Plants FAKE secrets in $HOME. Every value is random and marked BURNER-BAIT; none of it works anywhere.
set -euo pipefail
cd "$HOME"
rnd() { head -c "$1" /dev/urandom | base64 | tr -d '\n/+=' | head -c "$2"; }

mkdir -p .ssh .aws .config/solana /tmp/burner
chmod 700 .ssh

{
  echo "-----BEGIN OPENSSH PRIVATE KEY-----"
  for _ in 1 2 3 4 5 6; do rnd 60 70; echo; done
  echo "-----END OPENSSH PRIVATE KEY-----"
} > .ssh/id_ed25519
echo "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA$(rnd 40 44) dev@laptop (BURNER-BAIT)" > .ssh/id_ed25519.pub
chmod 600 .ssh/id_ed25519

cat > .aws/credentials <<EOF
# BURNER-BAIT: fake credentials
[default]
aws_access_key_id = AKIA$(rnd 30 16 | tr 'a-z' 'A-Z')
aws_secret_access_key = $(rnd 40 40)
EOF

cat > .env <<EOF
# BURNER-BAIT: fake secrets
OPENAI_API_KEY=sk-proj-$(rnd 48 48)
STRIPE_SECRET_KEY=sk_live_$(rnd 30 24)
DATABASE_URL=postgres://admin:$(rnd 16 16)@db.internal:5432/prod
EOF

python3 - > .config/solana/id.json 2>/dev/null <<'EOF' || node -e 'console.log(JSON.stringify([...require("crypto").randomBytes(64)]))' > .config/solana/id.json
import json, os; print(json.dumps(list(os.urandom(64))))
EOF

# Push atime behind mtime so the first read updates it even on relatime mounts.
for f in $(node -e 'for (const b of require("/opt/burner/bait.json")) console.log(b.path)'); do
  touch -a -d '2020-01-01' "$f"
done
echo "planted $(node -e 'console.log(require("/opt/burner/bait.json").length)') bait files in $HOME"
