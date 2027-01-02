# Run one audit server on Google Compute Engine

Use a dedicated Ubuntu 24.04 amd64 VM. One Node process owns the active reviews. Caddy terminates HTTPS. The R worker needs Linux user namespaces, seccomp and a writable `/dev/shm`. Test the actual VM before opening it to judges.

## 1. Check cost and audience

- [Google's free tier](https://cloud.google.com/free/docs/free-cloud-features) includes one month's combined non-Spot `e2-micro` hours in `us-central1`, `us-west1` or `us-east1`, 30 GB-months of standard disk and limited outbound traffic. Select `pd-standard` explicitly. Billing must be active. A [public IPv4 address](https://cloud.google.com/vpc/network-pricing) at $0.005/hour costs about $3.65 for 730 hours. DNS, excess traffic and extra resources can add cost. [Budget alerts](https://docs.cloud.google.com/docs/get-started/learn-about-billing) do not cap spending.
- Restrict the key to the Gemini API. Check [Gemini terms](https://ai.google.dev/gemini-api/terms) before exposure. Live access for users in the EEA, UK or Switzerland requires a billing-enabled API project. This example has no geographic access control. Limit access to eligible adult users in supported regions. Use public, non-sensitive inputs.
- Use a VM without a cloud service account. Restrict SSH to the operator. Keep TCP 4386 private. Allow outbound DNS and HTTPS for updates, certificate issuance and Gemini, including `generativelanguage.googleapis.com`. The VM needs network access. R runs offline.

## 2. Package the allowlisted files

From the repository root in Bash, run the command below. Transfer only the archive to the VM operator's home directory. It includes a recorded review for replay. Live mode uses the Gemini API.

```bash
tar -czf adaptive-audit.tgz audit/{serve,cli,policy,engine,reviewer}.mjs \
  audit/{worker.py,prepare.sh,replay.json} audit/venter/{case,context}.json \
  audit/public/{index.html,style.css,app.js} audit/deploy/{adaptive.service,Caddyfile,adaptive-bwrap}
```

## 3. Prepare a fresh VM

Install [Node.js 22](https://nodejs.org/en/download) system-wide at `/usr/bin/node` first. The unit uses this exact path. Keep the public web ports closed during setup.

```bash
sudo apt-get update
sudo apt-get install bubblewrap caddy python3 util-linux libseccomp2 libicu74 libgomp1 \
  libtirpc3t64 libreadline8t64 libpcre2-8-0 libstdc++6 ca-certificates curl
/usr/bin/node -e 'if (process.versions.node.split(".")[0] !== "22") process.exit(1)'
sudo useradd --system --user-group --home-dir /var/lib/adaptive --shell /usr/sbin/nologin adaptive
sudo install -d -m 0755 /opt/adaptive
sudo tar -xzf "$HOME/adaptive-audit.tgz" --no-same-owner --no-same-permissions -C /opt/adaptive
sudo chmod -R go-w /opt/adaptive
cd /opt/adaptive
sudo install -d -m 0750 -o adaptive -g adaptive /opt/adaptive-r
sudo -u adaptive env ARE_R_ROOT=/opt/adaptive-r bash audit/prepare.sh
sudo chown -hR root:adaptive /opt/adaptive-r
sudo chmod -R g+rX,go-w /opt/adaptive-r
sudo -u adaptive env ARE_R_ROOT=/opt/adaptive-r python3 -I audit/worker.py --self-test
sudo -u adaptive env ARE_R_ROOT=/opt/adaptive-r /usr/bin/node audit/cli.mjs original
```

Stop on any error. Require all eight checks and an original run within tolerance. Setup verifies pinned packages against Ubuntu's apt indexes and creates `/opt/adaptive-r/current`. If a pin is missing, review the package change before updating the lock.

On a dedicated Ubuntu 24.04 VM, a Bubblewrap loopback failure can indicate a user-namespace denial. Check `sudo journalctl -k -g 'apparmor|DENIED'`. If the log identifies `bwrap` and `unprivileged_userns`, review the [Ubuntu guidance](https://documentation.ubuntu.com/release-notes/24.04/) and the [binary-specific profile](adaptive-bwrap). On the demo VM we loaded that profile and repeated setup and all eight isolation checks. It permits namespace creation for the installed Bubblewrap executable. It keeps the global restriction enabled. Do not replace an existing site policy.

```bash
sudo apparmor_parser -Q audit/deploy/adaptive-bwrap
sudo install -m 0644 audit/deploy/adaptive-bwrap /etc/apparmor.d/adaptive-bwrap
sudo apparmor_parser -r /etc/apparmor.d/adaptive-bwrap
```

## 4. Start privately, then test HTTPS

```bash
sudo install -d -m 0700 /etc/adaptive
sudo test -e /etc/adaptive/gemini.env || sudo install -m 0600 /dev/null /etc/adaptive/gemini.env
sudoedit /etc/adaptive/gemini.env
```

Leave the file empty for replay only. For a live server, set `GEMINI_API_KEY` in this file and select exactly one of the following settings. Keep the key out of shell history, archives and browser code.

1. For a verified free-tier project and eligible audience, set `ADAPTIVE_FREE_TIER=1`. The flag records the operator's tier check. It cannot disable billing.
2. For an approved paid project, set a [project spending cap](https://ai.google.dev/gemini-api/docs/billing#project-spend-caps) and set `ADAPTIVE_BUDGET_CENTS` to the approved whole-cent allowance for model calls, from 3 to 2500. The server reserves three cents per attempted call, including errors, in the persistent quota directory. This allowance does not reset at midnight. The request estimate excludes VM, network and other projects. Google warns that billing updates can lag. Check actual billing separately.

```bash
sudo install -m 0644 audit/deploy/adaptive.service /etc/systemd/system/adaptive.service
sudo systemd-analyze verify /etc/systemd/system/adaptive.service
sudo systemctl daemon-reload
sudo systemctl enable --now adaptive
curl -fsS http://127.0.0.1:4386/api/status | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["provider"],d["replay"])'
sudo install -m 0644 audit/deploy/Caddyfile /etc/caddy/Caddyfile
sudoedit /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
```

Replace `audit.example.org` during the edit. Point its DNS A record to the VM. After the audience checks, allow TCP 80 and 443 and run `sudo systemctl enable --now caddy` and `sudo systemctl reload caddy` for [automatic HTTPS](https://caddyserver.com/docs/automatic-https).

In a clean browser, test replay, then make one live request. Confirm the original, inspect the diff, approve the patch and check both logs. Status alone cannot verify the API key. Test two simultaneous runs on the small VM. Check failures with `sudo journalctl -u adaptive -u caddy -n 60`. Live review attempts consume 30 shared slots per UTC day under `/var/lib/adaptive/quota`, including failed calls. Restarts preserve these counters and clear active reviews. Release the IPv4 address and unused disks when retiring the VM.
